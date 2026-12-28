//! Application adapter for the shared native PNG exporter.

use flaccompagnon_services::spectrogram::PngExport;
pub use flaccompagnon_services::spectrogram::{SpectrogramColor, SpectrogramSize};
use std::path::Path;

/// Render and atomically publish a lossless PNG, leaving failed/cancelled output intact.
pub fn render(
    input: &Path,
    output: &Path,
    size: SpectrogramSize,
    color: SpectrogramColor,
    preview: Option<flaccompagnon_core::inspection::PreviewSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(), String> {
    let dsd = flaccompagnon_core::spectrogram::requires_dsd_decoder(input);
    let decoder = dsd.then(crate::ffmpeg::resolve_ffmpeg).flatten();
    PngExport {
        size,
        color,
        replace_existing: true,
    }
    .write_with_preview(input, output, decoder.as_deref(), preview, cancelled)
}

#[cfg(test)]
#[path = "../tests/unit/spectrogram.rs"]
mod tests;
