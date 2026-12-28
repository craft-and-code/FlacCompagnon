//! FlacCompagnon spectrogram presets and atomic PNG publication.

use flaccompagnon_core::report;
use flaccompagnon_core::spectrogram::{AnalysisOptions, Palette, PlotSize, RenderOptions};
use serde::Deserialize;
use std::{cell::Cell, path::Path};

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
    /// Dimensions of the plot before adding the frame.
    pub fn dimensions(self) -> (u32, u32) {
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
    /// Green levels.
    Green,
    /// Blue levels match the desktop accent.
    #[default]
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
    /// Native color map for this preset.
    pub fn palette(self) -> Palette {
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

/// PNG export settings. By default an existing file is never replaced.
#[derive(Default)]
pub struct PngExport {
    /// Dimensions of the plot.
    pub size: SpectrogramSize,
    /// Spectral level palette.
    pub color: SpectrogramColor,
    /// Allow atomic replacement of an existing regular file.
    pub replace_existing: bool,
}

impl PngExport {
    /// Reject ambiguous paths before decoding. The writer also enforces
    /// the replacement policy if another process creates a PNG mid-render.
    fn validate(&self, input: &Path, output: &Path) -> Result<(), String> {
        if !output
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("png"))
        {
            return Err("Spectrogram destination must use a .png extension.".into());
        }
        report::validate_destination(output)
            .map_err(|error| format!("Cannot use PNG destination {}: {error}", output.display()))?;
        if output.exists() {
            if !self.replace_existing {
                return Err(format!(
                    "PNG already exists: {}. Choose another name or allow replacement.",
                    output.display()
                ));
            }
            // An audio symlink can point at a regular file with a .png name.
            if input
                .canonicalize()
                .ok()
                .zip(output.canonicalize().ok())
                .is_some_and(|(a, b)| a == b)
            {
                return Err("The PNG destination would replace the audio source.".into());
            }
        }
        Ok(())
    }

    /// Render a tagged PNG and publish it only after successful encoding.
    pub fn write(
        &self,
        input: &Path,
        output: &Path,
        ffmpeg: Option<&str>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), String> {
        self.write_with_preview(input, output, ffmpeg, None, cancelled)
    }

    /// Stream the current image without changing the atomic publication policy.
    pub fn write_with_preview(
        &self,
        input: &Path,
        output: &Path,
        ffmpeg: Option<&str>,
        preview: Option<flaccompagnon_core::inspection::PreviewSink<'_>>,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), String> {
        self.validate(input, output)?;
        let (width, height) = self.size.dimensions();
        let options = AnalysisOptions {
            width,
            height,
            ..Default::default()
        };
        let style = RenderOptions {
            palette: self.color.palette(),
            ..Default::default()
        };
        let png = super::render_with_preview(
            input,
            &options,
            &style,
            "FlacCompagnon",
            ffmpeg,
            preview,
            cancelled,
        )
        .map_err(|error| format!("Cannot render the spectrogram: {error}"))?;
        self.publish(output, png, cancelled)
    }

    fn publish(
        &self,
        output: &Path,
        png: super::RenderedPng,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), String> {
        let changed = Cell::new(false);
        // The atomic writer calls this again after staging and just before publication.
        let stop = || {
            if cancelled() {
                return true;
            }
            let stale = !png.source.is_current();
            changed.set(stale);
            stale
        };
        if self.replace_existing {
            report::write_atomic_bytes_cancellable(output, &png.bytes, &stop)
        } else {
            report::write_new_atomic_bytes(output, &png.bytes, &stop)
        }
        .map_err(|error| {
            let reason = if changed.get() {
                "The audio source changed during export.".into()
            } else {
                error.to_string()
            };
            format!("Cannot write PNG to {}: {reason}", output.display())
        })
    }
}

#[cfg(test)]
#[path = "../../tests/unit/spectrogram/export.rs"]
mod tests;
