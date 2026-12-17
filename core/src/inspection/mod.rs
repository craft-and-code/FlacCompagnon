//! A single verified track for an interactive inspector. Retain at most one
//! bounded PCM copy. Large programmes trade extra decode passes for bounded RAM.
mod envelope;
mod loudness;
mod overview;
mod preview;
mod revision;
use crate::analysis::{analyzer::CLIP_THRESHOLD, clipping::ClipState, truepeak::TruePeak};
use crate::spectrogram::{AnalysisOptions, SignalInfo, Spectrogram, SpectrogramBuilder};
use crate::{decode::measure, hash::file_digest_cancellable, AnalysisError};
pub use envelope::Envelope;
pub use loudness::LoudnessPoint;
pub use overview::{Clip, Overview, Peaks};
pub use preview::{PreviewEvent, PreviewSink};
use revision::{unchanged, Revision};
use std::fs::Metadata;
use std::path::{Path, PathBuf};

/// Exact source identity, dimensions and optional decoded sample cache.
pub struct Source {
    path: PathBuf,
    decoder: Option<String>,
    revision: Revision,
    info: SignalInfo,
    pcm: Option<Vec<f32>>,
}

fn invalid() -> AnalysisError {
    AnalysisError::Decode("Invalid or changed inspection source or range".into())
}

impl Source {
    /// Decode at native rate and locate signal events using the same meters as analysis.
    pub fn open(
        path: &Path,
        decoder: Option<String>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(Self, Overview), AnalysisError> {
        Self::open_with_preview(path, decoder, None, cancelled).map(|(s, o, _)| (s, o))
    }

    /// As [`Source::open`], also computing a spectrogram of the whole track
    /// with these options in the same decode pass and reporting its columns
    /// as they finish. The spectrogram is `None` if it could not be built.
    pub fn open_with_preview(
        path: &Path,
        decoder: Option<String>,
        preview: Option<(&AnalysisOptions, PreviewSink<'_>)>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(Self, Overview, Option<Spectrogram>), AnalysisError> {
        let stamp = path.metadata()?;
        let result = Self::open_once(path, decoder.clone(), preview, cancelled, &stamp);
        if result.is_ok() || cancelled() {
            return result;
        }
        let Ok(after) = path.metadata() else {
            return result;
        };
        if crate::hash::same_file_and_mtime(&stamp, &after)
            && !crate::hash::same_source(&stamp, &after)
        {
            Self::open_once(path, decoder, preview, cancelled, &after)
        } else {
            result
        }
    }

    fn open_once(
        path: &Path,
        decoder: Option<String>,
        preview: Option<(&AnalysisOptions, PreviewSink<'_>)>,
        cancelled: &dyn Fn() -> bool,
        stamp: &Metadata,
    ) -> Result<(Self, Overview, Option<Spectrogram>), AnalysisError> {
        std::thread::scope(|scope| {
            let worker =
                preview.map(|(options, sink)| preview::Worker::spawn(scope, options.clone(), sink));
            let (source, overview) = Self::decode_once(path, decoder, &worker, cancelled, stamp)?;
            Ok((source, overview, worker.and_then(preview::Worker::finish)))
        })
    }

    fn decode_once(
        path: &Path,
        decoder: Option<String>,
        worker: &Option<preview::Worker<'_>>,
        cancelled: &dyn Fn() -> bool,
        stamp: &Metadata,
    ) -> Result<(Self, Overview), AnalysisError> {
        let digest = file_digest_cancellable(path, cancelled)?;
        unchanged(path, stamp, cancelled)?;
        let mut clip = ClipState::new(CLIP_THRESHOLD);
        let mut clips = Vec::new();
        let mut index = 0u64;
        let ((source, mut meter, mut overview), _) = measure::selected(
            path,
            None,
            decoder.as_deref(),
            cancelled,
            |info, frames| {
                let channels = info.channels;
                if !(1..=32).contains(&channels) || info.sample_rate == 0 || frames == 0 {
                    return Err(invalid());
                }
                let count = usize::try_from(frames)
                    .ok()
                    .and_then(|n| n.checked_mul(channels));
                let pcm = count
                    .filter(|n| *n <= 192 * 1024 * 1024 / size_of::<f32>())
                    .and_then(|n| {
                        let mut samples = Vec::new();
                        samples.try_reserve_exact(n).ok().map(|_| samples)
                    });
                let signal = SignalInfo {
                    channels,
                    sample_rate: info.sample_rate,
                    frames,
                };
                if let Some(worker) = worker {
                    worker.start(signal);
                }
                let source = Self {
                    path: path.into(),
                    decoder: decoder.clone(),
                    revision: Revision::new(stamp.clone(), digest.sha256.clone()),
                    info: signal,
                    pcm,
                };
                Ok((source, TruePeak::new(channels), Envelope::new(frames)))
            },
            |(source, meter, overview), samples| {
                let info = source.info;
                if !samples.len().is_multiple_of(info.channels)
                    || (samples.len() / info.channels) as u64 > info.frames.saturating_sub(index)
                    || samples.iter().any(|s| !s.is_finite())
                {
                    return Err(invalid());
                }
                if let Some(data) = &mut source.pcm {
                    data.extend_from_slice(samples)
                }
                if let Some(worker) = worker {
                    worker.push(samples);
                }
                for frame in samples.chunks_exact(info.channels) {
                    meter.push_frame(frame);
                    clip.observe_frame(frame, |ch, back| {
                        if clips.len() < 256 {
                            clips.push(Clip {
                                start: index.saturating_sub(u64::from(back)) as f64
                                    / f64::from(info.sample_rate),
                                channel: ch + 1,
                            });
                        }
                    });
                    overview.push(index, frame);
                    index += 1;
                }
                Ok(())
            },
        )?;
        let info = source.info;
        if index != info.frames {
            return Err(invalid());
        }
        unchanged(path, stamp, cancelled)?;
        meter.flush_tail();
        let (channel, frame) = meter.location();
        let values = clip.finish(info.channels, index);
        overview.finish();
        let rate = f64::from(info.sample_rate);
        let summary = Overview {
            duration: index as f64 / rate,
            sample_rate: info.sample_rate,
            number_of_channels: info.channels,
            peaks: Peaks {
                clips,
                count: values.clip_events,
                peak: values.peak,
                true_peak: meter.peak(),
                channel: channel + 1,
                time: frame.min(index as f64) / rate,
            },
            overview,
            digest: digest.sha256,
            crc: digest.crc32,
        };
        Ok((source, summary))
    }

    fn range(&self, start: f64, end: f64) -> Result<(u64, u64), AnalysisError> {
        let rate = f64::from(self.info.sample_rate);
        if !start.is_finite()
            || !end.is_finite()
            || start < 0.0
            || start >= end
            || end > self.info.frames as f64 / rate + 1.0 / rate
        {
            return Err(invalid());
        }
        let a = (start * rate).floor() as u64;
        let b = ((end * rate).ceil() as u64).min(self.info.frames);
        if a >= b {
            return Err(invalid());
        }
        Ok((a, b))
    }

    fn visit(
        &self,
        (start, end): (u64, u64),
        cancelled: &dyn Fn() -> bool,
        mut push: impl FnMut(&[f32]) -> Result<(), AnalysisError>,
    ) -> Result<(), AnalysisError> {
        let stamp = self.revision.admit(&self.path, cancelled)?;
        let channels = self.info.channels;
        let offset = |n: u64| {
            usize::try_from(n)
                .ok()
                .and_then(|v| v.checked_mul(channels))
                .ok_or_else(invalid)
        };
        if let Some(pcm) = &self.pcm {
            for packet in pcm
                .get(offset(start)?..offset(end)?)
                .ok_or_else(invalid)?
                .chunks(4096 * channels)
            {
                if cancelled() {
                    return Err(invalid());
                }
                push(packet)?;
            }
        } else {
            let mut cursor = 0u64;
            measure::selected(
                &self.path,
                None,
                self.decoder.as_deref(),
                cancelled,
                |info, n| {
                    if info.channels == channels
                        && info.sample_rate == self.info.sample_rate
                        && n == self.info.frames
                    {
                        Ok(())
                    } else {
                        Err(invalid())
                    }
                },
                |_, samples| {
                    let next = cursor + (samples.len() / channels) as u64;
                    if next > start && cursor < end {
                        let range =
                            offset(start.saturating_sub(cursor))?..offset(end.min(next) - cursor)?;
                        push(samples.get(range).ok_or_else(invalid)?)?;
                    }
                    cursor = next;
                    Ok(())
                },
            )?;
        }
        unchanged(&self.path, &stamp, cancelled)
    }

    /// Build a linear-power spectrum for only the selected interval.
    pub fn spectrum(
        &self,
        start: f64,
        end: f64,
        options: AnalysisOptions,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Spectrogram, AnalysisError> {
        let range = self.range(start, end)?;
        let frames = range.1 - range.0;
        let convert = |e: crate::spectrogram::Error| AnalysisError::Decode(e.to_string());
        let mut builder = SpectrogramBuilder::new(
            SignalInfo {
                frames,
                ..self.info
            },
            options,
        )
        .map_err(convert)?;
        self.visit(range, cancelled, |s| {
            builder
                .push_interleaved_cancellable(s, cancelled)
                .map_err(convert)
        })?;
        builder.finish_cancellable(cancelled).map_err(convert)
    }
}

#[cfg(test)]
#[path = "../../tests/unit/inspection.rs"]
mod tests;
