//! Progressive source-sample display envelopes, independent of playback effects.
use crate::AnalysisError;
use std::path::Path;
/// Complete source duration and bounded equal-width peak buckets.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Waveform {
    /// Complete duration from counted source frames.
    pub duration_ms: u64,
    /// Absolute sample peaks; amplitudes above unity remain visible evidence.
    pub peaks: Vec<f32>,
    /// Frames per bucket, except the possibly shorter final bucket.
    pub bucket_frames: u64,
    /// Actual decoded source clock.
    pub sample_rate: u32,
}
/// One bounded envelope across arbitrary complete PCM blocks.
pub struct Envelope {
    peaks: Vec<f32>,
    width: u64,
    used: u64,
    peak: f32,
    frames: u64,
}
impl Default for Envelope {
    fn default() -> Self {
        Self::new()
    }
}
impl Envelope {
    /// Allocate no programme-sized buffer; compact only completed adjacent buckets.
    pub fn new() -> Self {
        Self {
            peaks: vec![],
            width: 256,
            used: 0,
            peak: 0.,
            frames: 0,
        }
    }
    /// Counted complete source frames.
    pub fn frames(&self) -> u64 {
        self.frames
    }
    fn push(&mut self, peak: f32) {
        self.frames += 1;
        self.used += 1;
        self.peak = self.peak.max(peak.abs());
        if self.used == self.width {
            self.peaks.push(self.peak);
            self.used = 0;
            self.peak = 0.;
            if self.peaks.len() == 2048 {
                self.peaks = self
                    .peaks
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .map(|v| v[0].max(v[1]))
                    .collect();
                self.width *= 2;
            }
        }
    }
    /// Validate the entire packet before advancing the envelope.
    pub fn push_interleaved(
        &mut self,
        samples: &[f32],
        channels: usize,
    ) -> Result<(), AnalysisError> {
        if channels == 0
            || channels > 32
            || !samples.len().is_multiple_of(channels)
            || samples.iter().any(|v| !v.is_finite())
            || self
                .frames
                .checked_add((samples.len() / channels) as u64)
                .is_none()
        {
            return Err(AnalysisError::Decode("invalid waveform PCM".into()));
        }
        for frame in samples.chunks_exact(channels) {
            self.push(frame.iter().copied().map(f32::abs).fold(0., f32::max));
        }
        Ok(())
    }
    /// Retain the final partial bucket and actual source duration.
    pub fn finish(mut self, rate: u32) -> Result<Waveform, AnalysisError> {
        if rate == 0 || self.frames == 0 {
            return Err(AnalysisError::Decode(
                "empty waveform or invalid clock".into(),
            ));
        }
        if self.used > 0 {
            self.peaks.push(self.peak);
        }
        Ok(Waveform {
            duration_ms: self.frames.saturating_mul(1000) / u64::from(rate),
            peaks: self.peaks,
            bucket_frames: self.width,
            sample_rate: rate,
        })
    }
}
/// Measure the same unprocessed PCM accepted by the shared spectral adapter.
/// Default SACD input means its complete preferred programme, never one arbitrary track.
pub fn analyze_file(
    path: &Path,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Waveform, AnalysisError> {
    analyze_source(path, None, ffmpeg, cancelled)
}
/// Measure one checked SACD track with the same envelope used by ordinary files.
pub fn analyze_sacd_selection(
    path: &Path,
    selection: crate::dsd::SacdSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<Waveform, AnalysisError> {
    analyze_source(path, Some(selection), None, cancelled)
}
fn analyze_source(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Waveform, AnalysisError> {
    let ((envelope, _), info) = crate::decode::measure::selected(
        path,
        selection,
        ffmpeg,
        cancelled,
        |info, _| Ok((Envelope::new(), info.channels)),
        |(state, channels), samples| state.push_interleaved(samples, *channels),
    )?;
    envelope.finish(info.sample_rate)
}
#[cfg(test)]
#[path = "../tests/unit/waveform.rs"]
mod tests;
