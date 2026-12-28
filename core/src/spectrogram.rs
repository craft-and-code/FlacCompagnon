//! File-to-spectrogram adapter over the independent Rust renderer.
//!
//! Two bounded decode passes count real frames, then place every FFT window on
//! that exact timeline. Untrusted duration hints cannot crop the end or stretch
//! the axis. No complete track or generated image is written to disk here.

use crate::{AnalysisError, BasicInfo};
pub use flaccompagnon_spectrogram::*;
use std::{
    fs::Metadata,
    path::{Path, PathBuf},
};

/// File revision used by a completed measurement. Exporters can check it again before publishing.
pub struct SpectrumSource {
    path: PathBuf,
    stamp: Metadata,
}

impl SpectrumSource {
    /// Check that the path still points to the file revision that supplied the samples.
    pub fn is_current(&self) -> bool {
        self.path
            .metadata()
            .is_ok_and(|current| crate::hash::same_source(&self.stamp, &current))
    }
}

/// Measure an audio file at its native decoded rate, without an external renderer.
/// Admitted DSF/DFF, DST and SACD programmes use the shared native wideband decoder.
/// `ffmpeg` remains a compatibility option for other existing DSD rates.
pub fn analyze_file(
    path: &Path,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    analyze_file_with_preview(path, options, ffmpeg, None, cancelled)
}

/// Report settled columns while computing the exact spectrum used for PNG export.
pub fn analyze_file_with_preview(
    path: &Path,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    preview: Option<crate::inspection::PreviewSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    analyze_file_with_source(path, options, ffmpeg, preview, cancelled)
        .map(|(spectrum, info, _)| (spectrum, info))
}

/// Measure and stream the spectrum, returning the source revision for the exporter to recheck.
pub fn analyze_file_with_source(
    path: &Path,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    preview: Option<crate::inspection::PreviewSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo, SpectrumSource), AnalysisError> {
    analyze_source(path, None, options, ffmpeg, preview, cancelled)
}
/// Measure only one checked SACD track; no extraction or whole-programme substitution.
pub fn analyze_sacd_selection(
    path: &Path,
    selection: crate::dsd::SacdSelection,
    options: &AnalysisOptions,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    analyze_source(path, Some(selection), options, None, None, cancelled)
        .map(|(spectrum, info, _)| (spectrum, info))
}
fn analyze_source(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    preview: Option<crate::inspection::PreviewSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo, SpectrumSource), AnalysisError> {
    let (builder, info, stamp) = crate::decode::measure::selected(
        path,
        selection,
        ffmpeg,
        cancelled,
        |info, frames| {
            crate::inspection::Progressive::new(
                SignalInfo {
                    sample_rate: info.sample_rate,
                    channels: info.channels,
                    frames,
                },
                options.clone(),
                preview,
            )
            .map_err(convert_error)
        },
        |builder, samples| builder.push(samples, cancelled).map_err(convert_error),
    )?;
    let data = builder.finish(cancelled).map_err(convert_error)?;
    let source = SpectrumSource {
        path: path.into(),
        stamp,
    };
    if cancelled() || !source.is_current() {
        return Err(AnalysisError::Decode(
            "audio source changed or spectrogram generation cancelled".into(),
        ));
    }
    Ok((data, info, source))
}

/// Format actual decoded properties for a standalone image; unknown depth stays unknown.
pub fn audio_description(info: &BasicInfo) -> String {
    let rate = f64::from(info.sample_rate) / 1000.0;
    let depth = info
        .bits
        .map(|bits| format!("{bits}-bit"))
        .unwrap_or_else(|| info.format.clone());
    let channels = match info.channels {
        1 => "Mono".into(),
        2 => "Stereo".into(),
        count => format!("{count} channels"),
    };
    format!("{rate} kHz · {depth} · {channels}")
}

/// Whether this DSD source still requires the optional legacy external decoder.
pub fn requires_dsd_decoder(path: &Path) -> bool {
    crate::decode::has_dsd_signature(path)
        && crate::dsd::parse(path).is_ok_and(|info| {
            !info.dst_compressed
                && !aede_audio::dsd::supports_pcm_profile(info.sample_rate, info.channels)
        })
}

fn convert_error(error: flaccompagnon_spectrogram::Error) -> AnalysisError {
    AnalysisError::Decode(error.to_string())
}

#[cfg(test)]
#[path = "../tests/unit/spectrogram.rs"]
mod tests;
