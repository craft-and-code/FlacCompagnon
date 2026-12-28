//! Reading back a span of an opened track: from the cached PCM when it fits
//! in memory, otherwise by decoding the file again.

use super::{invalid, revision::unchanged, Source};
use crate::decode::measure;
use crate::spectrogram::{AnalysisOptions, SignalInfo, Spectrogram};
use crate::AnalysisError;
use std::fs::Metadata;

impl Source {
    pub(super) fn range(&self, start: f64, end: f64) -> Result<(u64, u64), AnalysisError> {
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

    pub(super) fn visit(
        &self,
        (start, end): (u64, u64),
        cancelled: &dyn Fn() -> bool,
        mut push: impl FnMut(&[f32]) -> Result<(), AnalysisError>,
    ) -> Result<Metadata, AnalysisError> {
        let stamp = self.verified_stamp(cancelled)?;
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
        unchanged(&self.path, &stamp, cancelled)?;
        Ok(stamp)
    }

    /// Build a linear-power spectrum for only the selected interval.
    pub fn spectrum(
        &self,
        start: f64,
        end: f64,
        options: AnalysisOptions,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Spectrogram, AnalysisError> {
        self.spectrum_with_preview(start, end, options, None, cancelled)
    }

    /// Stream settled columns for the visible span, including channel and FFT changes.
    pub fn spectrum_with_preview(
        &self,
        start: f64,
        end: f64,
        options: AnalysisOptions,
        sink: Option<super::PreviewSink<'_>>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Spectrogram, AnalysisError> {
        let range = self.range(start, end)?;
        let frames = range.1 - range.0;
        let convert = |e: crate::spectrogram::Error| AnalysisError::Decode(e.to_string());
        let mut builder = super::Progressive::new(
            SignalInfo {
                frames,
                ..self.info
            },
            options,
            sink,
        )
        .map_err(convert)?;
        let stamp = self.visit(range, cancelled, |s| {
            builder.push(s, cancelled).map_err(convert)
        })?;
        let spectrum = builder.finish(cancelled).map_err(convert)?;
        // The last FFT windows can complete after the decoder has finished.
        unchanged(&self.path, &stamp, cancelled)?;
        Ok(spectrum)
    }
}
