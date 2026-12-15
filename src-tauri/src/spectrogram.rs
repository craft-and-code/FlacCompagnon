//! Application adapter for the reusable Rust spectrogram and PNG engine.

use flaccompagnon_spectrogram::{AnalysisOptions, Palette, PlotSize, RenderOptions};
use serde::Deserialize;
use std::path::Path;

/// Preferred plot size; the legacy `half` storage value now means 1200×627.
#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SpectrogramSize {
    /// Standard plot, preserving the former 900:470 proportions.
    #[default]
    Half,
    /// Existing large plot, 1800×940.
    Full,
}

impl SpectrogramSize {
    fn dimensions(self) -> (u32, u32) {
        match self {
            Self::Half => PlotSize::Standard.dimensions(),
            Self::Full => PlotSize::Large.dimensions(),
        }
    }
}

/// Level palette selected in the native menu; persisted monochrome names stay valid.
#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SpectrogramColor {
    /// Shared green default in FlacCompagnon and Aède.
    #[default]
    Green,
    /// Blue levels.
    Blue,
    /// Amber levels.
    Amber,
    /// Violet levels.
    Violet,
    /// Two hues: blue and amber.
    BlueAmber,
    /// Two hues: violet and amber.
    VioletAmber,
    /// Three hues: blue, violet and amber.
    BlueVioletAmber,
    /// Historical FFmpeg intensity hues with native spectral measurements.
    LegacyIntensity,
}

impl SpectrogramColor {
    fn palette(self) -> Palette {
        match self {
            Self::Green => Palette::green(),
            Self::Blue => Palette::blue(),
            Self::Amber => Palette::amber(),
            Self::Violet => Palette::violet(),
            Self::BlueAmber => Palette::two_tone([40, 80, 180], [246, 196, 105]),
            Self::VioletAmber => Palette::two_tone([100, 50, 160], [246, 196, 105]),
            Self::BlueVioletAmber => {
                Palette::three_tone([40, 80, 180], [170, 75, 190], [246, 196, 105])
            }
            Self::LegacyIntensity => Palette::legacy_intensity(),
        }
    }
}

/// Render and atomically publish a lossless PNG, leaving failed/cancelled output intact.
pub fn render(
    input: &Path,
    output: &Path,
    size: SpectrogramSize,
    color: SpectrogramColor,
    cancelled: &dyn Fn() -> bool,
) -> Result<(), String> {
    if !output
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("png"))
    {
        return Err("Spectrogram destination must use a .png extension.".into());
    }
    flaccompagnon_core::report::validate_destination(output)
        .map_err(|error| format!("Cannot use PNG destination {}: {error}", output.display()))?;
    let (width, height) = size.dimensions();
    let options = AnalysisOptions {
        width,
        height,
        ..Default::default()
    };
    let dsd = flaccompagnon_core::spectrogram::requires_dsd_decoder(input);
    let decoder = dsd.then(crate::ffmpeg::resolve_ffmpeg).flatten();
    let style = RenderOptions {
        palette: color.palette(),
        ..Default::default()
    };
    let bytes = flaccompagnon_services::spectrogram::render_png(
        input,
        &options,
        &style,
        "FlacCompagnon",
        decoder.as_deref(),
        cancelled,
    )
    .map_err(|error| format!("Cannot render the spectrogram: {error}"))?;
    flaccompagnon_core::report::write_atomic_bytes_cancellable(output, &bytes, cancelled)
        .map_err(|error| format!("Cannot write PNG to {}: {error}", output.display()))
}

#[cfg(test)]
#[path = "../tests/unit/spectrogram.rs"]
mod tests;
