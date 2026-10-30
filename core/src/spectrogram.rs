//! File-to-spectrogram adapter over the independent Rust renderer.
//!
//! Two bounded decode passes count real frames, then place every FFT window on
//! that exact timeline. Untrusted duration hints cannot crop the end or stretch
//! the axis. No complete track or generated image is written to disk here.

use crate::{AnalysisError, BasicInfo};
pub use flaccompagnon_spectrogram::*;
use std::path::Path;

/// Measure an audio file at its native decoded rate, without an external renderer.
/// Admitted DSF/DFF, DST and SACD programmes use the shared native wideband decoder.
/// `ffmpeg` remains a compatibility option for other existing DSD rates.
pub fn analyze_file(
    path: &Path,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    analyze_source(path, None, options, ffmpeg, cancelled)
}
/// Measure only one checked SACD track; no extraction or whole-programme substitution.
pub fn analyze_sacd_selection(
    path: &Path,
    selection: crate::dsd::SacdSelection,
    options: &AnalysisOptions,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    analyze_source(path, Some(selection), options, None, cancelled)
}
fn analyze_source(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    options: &AnalysisOptions,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Spectrogram, BasicInfo), AnalysisError> {
    let (builder, info) = crate::decode::measure::selected(
        path,
        selection,
        ffmpeg,
        cancelled,
        |info, frames| {
            SpectrogramBuilder::new(
                SignalInfo {
                    sample_rate: info.sample_rate,
                    channels: info.channels,
                    frames,
                },
                options.clone(),
            )
            .map_err(convert_error)
        },
        |builder, samples| {
            builder
                .push_interleaved_cancellable(samples, cancelled)
                .map_err(convert_error)
        },
    )?;
    let data = builder
        .finish_cancellable(cancelled)
        .map_err(convert_error)?;
    Ok((data, info))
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
