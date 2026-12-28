//! A single verified track for an interactive inspector. Retain at most one
//! bounded PCM copy. Large programmes trade extra decode passes for bounded RAM.
mod envelope;
mod loudness;
mod overview;
mod preview;
mod progress;
mod range;
mod reopen;
mod revision;
use crate::analysis::{analyzer::CLIP_THRESHOLD, clipping::ClipState, truepeak::TruePeak};
use crate::spectrogram::{AnalysisOptions, SignalInfo, Spectrogram};
use crate::{
    decode::measure,
    hash::{file_digest_reporting, FileDigest},
    AnalysisError,
};
pub use envelope::Envelope;
pub use loudness::LoudnessPoint;
pub use overview::{Clip, Overview, Peaks};
pub(crate) use preview::Progressive;
pub use preview::{PreviewEvent, PreviewSink};
pub use progress::{OpenProgress, OpenStage};
pub use reopen::VerifiedSource;
use revision::{unchanged, Revision};
use std::fs::Metadata;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Exact source identity, dimensions and optional decoded sample cache.
pub struct Source {
    path: PathBuf,
    decoder: Option<String>,
    revision: Arc<Revision>,
    info: SignalInfo,
    pcm: Option<Vec<f32>>,
}

/// Message for actions that require the audio revision already on screen.
pub const SOURCE_CHANGED: &str =
    "The audio file has changed or is unavailable. Analyze the file again to inspect it.";

fn invalid() -> AnalysisError {
    AnalysisError::Decode("Invalid or changed inspection source or range".into())
}

/// Verify a report checksum against the current fingerprint or a verified overview.
pub fn check_report_crc32(actual: &str, expected: Option<&str>) -> Result<(), AnalysisError> {
    if expected
        .is_some_and(|expected| !expected.is_empty() && !expected.eq_ignore_ascii_case(actual))
    {
        return Err(AnalysisError::Decode(
            "The file has changed since analysis. Analyze it again.".into(),
        ));
    }
    Ok(())
}

impl Source {
    /// Decode at native rate and locate signal events using the same meters as analysis.
    pub fn open(
        path: &Path,
        decoder: Option<String>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(Self, Overview), AnalysisError> {
        Self::open_with_preview(path, decoder, None, &|_| {}, cancelled).map(|(s, o, _)| (s, o))
    }

    /// As [`Source::open`], also computing a spectrogram of the whole track
    /// with these options in the same decode pass and reporting its columns
    /// as they finish. The spectrogram is `None` if it could not be built.
    /// `progress` hears each opening step, for a live status line.
    pub fn open_with_preview(
        path: &Path,
        decoder: Option<String>,
        preview: Option<(&AnalysisOptions, PreviewSink<'_>)>,
        progress: OpenProgress<'_>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(Self, Overview, Option<Spectrogram>), AnalysisError> {
        Self::open_with_checked_preview(path, decoder, None, preview, progress, cancelled)
    }

    /// Open with a preview after checking the file against a report's CRC32, when supplied.
    /// Check the digest from the opening read before decoding or emitting any preview columns.
    pub fn open_with_checked_preview(
        path: &Path,
        decoder: Option<String>,
        expected_crc32: Option<&str>,
        preview: Option<(&AnalysisOptions, PreviewSink<'_>)>,
        progress: OpenProgress<'_>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(Self, Overview, Option<Spectrogram>), AnalysisError> {
        let stamp = path.symlink_metadata()?;
        let open = |stamp: &Metadata| {
            Self::open_once(
                path,
                decoder.clone(),
                expected_crc32,
                preview,
                progress,
                cancelled,
                stamp,
            )
        };
        let result = open(&stamp);
        if result.is_ok() || cancelled() {
            return result;
        }
        let Ok(after) = path.symlink_metadata() else {
            return result;
        };
        if crate::hash::same_file_and_mtime(&stamp, &after)
            && !crate::hash::same_source(&stamp, &after)
        {
            open(&after)
        } else {
            result
        }
    }

    fn open_once(
        path: &Path,
        decoder: Option<String>,
        expected_crc32: Option<&str>,
        preview: Option<(&AnalysisOptions, PreviewSink<'_>)>,
        progress: OpenProgress<'_>,
        cancelled: &dyn Fn() -> bool,
        stamp: &Metadata,
    ) -> Result<(Self, Overview, Option<Spectrogram>), AnalysisError> {
        let digest = file_digest_reporting(path, cancelled, &|done, total| {
            progress(OpenStage::Hashing { done, total });
        })?;
        unchanged(path, stamp, cancelled)?;
        check_report_crc32(&digest.crc32, expected_crc32)?;
        std::thread::scope(|scope| {
            let worker =
                preview.map(|(options, sink)| preview::Worker::spawn(scope, options.clone(), sink));
            match Self::decode_once(path, decoder, &worker, digest, progress, cancelled, stamp) {
                Ok((source, overview)) => {
                    let spectrum = worker.and_then(|worker| worker.finish(cancelled));
                    unchanged(path, stamp, cancelled)?;
                    Ok((source, overview, spectrum))
                }
                Err(error) => {
                    if let Some(worker) = worker {
                        worker.abort();
                    }
                    Err(error)
                }
            }
        })
    }

    fn decode_once(
        path: &Path,
        decoder: Option<String>,
        worker: &Option<preview::Worker<'_>>,
        digest: FileDigest,
        progress: OpenProgress<'_>,
        cancelled: &dyn Fn() -> bool,
        stamp: &Metadata,
    ) -> Result<(Self, Overview), AnalysisError> {
        let mut clip = ClipState::new(CLIP_THRESHOLD);
        let mut clips = Vec::new();
        let mut index = 0u64;
        let mut reported = 0u64;
        progress(OpenStage::Counting);
        let ((source, mut meter, mut overview), _, _) = measure::selected(
            path,
            None,
            decoder.as_deref(),
            cancelled,
            |info, frames| {
                unchanged(path, stamp, cancelled)?;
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
                progress(OpenStage::Decoding {
                    done: 0,
                    total: frames,
                });
                let source = Self {
                    path: path.into(),
                    decoder: decoder.clone(),
                    revision: Arc::new(Revision::new(stamp.clone(), digest.sha256.clone())),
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
                if index - reported >= (info.frames / progress::STEPS).max(1) {
                    reported = index;
                    progress(OpenStage::Decoding {
                        done: index,
                        total: info.frames,
                    });
                }
                Ok(())
            },
        )?;
        let info = source.info;
        if index != info.frames {
            return Err(invalid());
        }
        progress(OpenStage::Measuring);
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
}

#[cfg(test)]
#[path = "../../tests/unit/inspection.rs"]
mod tests;
