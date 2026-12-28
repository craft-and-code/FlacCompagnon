//! Chart measurements for one track page.

use flaccompagnon_core::inspection::{PreviewSink, Source};
use flaccompagnon_core::spectrogram::{
    requires_dsd_decoder, AnalysisOptions, Color, ColorStop, Palette, Spectrogram,
};
use std::path::Path;
use std::sync::Arc;

/// About 230 dots per inch at the printed width.
pub const SPECTROGRAM_SIZE: (u32, u32) = (1600, 560);
/// The colors span these levels, in dBFS per bin.
const LEVELS: (f64, f64) = (-120.0, -20.0);
/// Two-decibel color steps look continuous and compress to half the size.
const SHADES: usize = 51;
/// More points than the printed lines can resolve only enlarge the file.
pub(super) const POINTS: usize = 950;

/// Row-major RGB pixels, from the highest frequency down.
#[derive(Debug, Clone)]
pub(super) struct Picture {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// One track's chart data, small enough to keep for a whole selection.
#[derive(Debug, Clone)]
pub struct Charts {
    pub(super) duration: f64,
    /// Highest frequency the sample rate can hold, in Hz.
    pub(super) nyquist: f64,
    pub(super) picture: Arc<Picture>,
    /// Lowest and highest sample of equal time slices.
    pub(super) waveform: Vec<(f32, f32)>,
    /// Seconds and measured LUFS, preserving gaps where the sound could not be measured.
    pub(super) momentary: Vec<(f64, Option<f32>)>,
    pub(super) short_term: Vec<(f64, Option<f32>)>,
}

/// Measure a track's spectrogram, waveform and loudness.
/// If an analysis checksum is available, omit charts for a different file revision.
/// `ffmpeg` is only used for DSD rates the built-in decoder does not cover.
pub fn measure_charts(
    path: &Path,
    expected_crc32: Option<&str>,
    ffmpeg: impl FnOnce() -> Option<String>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Charts, String> {
    measure_charts_with_preview(path, expected_crc32, ffmpeg, &|_| {}, cancelled)
}

/// Use the same measurements for the live preview and the printable charts.
pub fn measure_charts_with_preview(
    path: &Path,
    expected_crc32: Option<&str>,
    ffmpeg: impl FnOnce() -> Option<String>,
    preview: PreviewSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Charts, String> {
    let decoder = requires_dsd_decoder(path).then(ffmpeg).flatten();
    let options = AnalysisOptions {
        width: SPECTROGRAM_SIZE.0,
        height: SPECTROGRAM_SIZE.1,
        ..Default::default()
    };
    let (source, overview, spectrogram) = Source::open_with_checked_preview(
        path,
        decoder,
        expected_crc32,
        Some((&options, preview)),
        &|_| {},
        cancelled,
    )
    .map_err(|error| error.to_string())?;
    let spectrogram = spectrogram.ok_or("The spectrogram could not be measured.")?;
    let loudness = source
        .loudness(cancelled)
        .map_err(|error| error.to_string())?;
    let curve = |level: fn(&flaccompagnon_core::inspection::LoudnessPoint) -> Option<f32>| {
        loudness
            .iter()
            .map(|point| (point.time, level(point)))
            .collect()
    };
    Ok(Charts {
        duration: overview.duration(),
        nyquist: f64::from(overview.sample_rate()) / 2.0,
        picture: Arc::new(picture(&spectrogram)?),
        waveform: slices(overview.waveform().extrema().collect()),
        momentary: curve(|point| point.momentary),
        short_term: curve(|point| point.short_term),
    })
}

/// Join neighboring slices without losing a peak.
fn slices(samples: Vec<(f32, f32)>) -> Vec<(f32, f32)> {
    let every = samples.len().div_ceil(POINTS).max(1);
    samples
        .chunks(every)
        .map(|part| {
            part.iter().fold(
                (f32::INFINITY, f32::NEG_INFINITY),
                |(low, high), &(min, max)| (low.min(min), high.max(max)),
            )
        })
        .collect()
}

/// Dark ink on white paper: silence stays white, so a printed page saves ink
/// and an empty band above a cutoff is plain to see.
fn palette() -> Palette {
    let stops: [(f64, Color); 6] = [
        (0.0, [255, 255, 255]),
        (0.08, [222, 231, 250]),
        (0.4, [150, 176, 234]),
        (0.65, [58, 98, 206]),
        (0.85, [24, 48, 130]),
        (1.0, [10, 18, 50]),
    ];
    Palette {
        stops: stops
            .map(|(position, color)| ColorStop { position, color })
            .into(),
    }
}

fn picture(data: &Spectrogram) -> Result<Picture, String> {
    let palette = palette();
    let shades: Vec<Color> = (0..SHADES)
        .map(|shade| palette.color(shade as f64 / (SHADES - 1) as f64))
        .collect();
    let (width, height) = data.dimensions();
    let mut pixels = Vec::with_capacity(width as usize * height as usize * 3);
    for row in (0..height).rev() {
        for column in 0..width {
            let level = data
                .level_db(column, row)
                .ok_or("The spectrogram is incomplete.")?;
            let position = ((level - LEVELS.0) / (LEVELS.1 - LEVELS.0)).clamp(0.0, 1.0);
            let shade = (position * (SHADES - 1) as f64).round() as usize;
            pixels.extend_from_slice(shades.get(shade).unwrap_or(&[255, 255, 255]));
        }
    }
    Ok(Picture {
        width,
        height,
        pixels,
    })
}

#[cfg(test)]
#[path = "../../tests/unit/pdf_report/charts.rs"]
mod tests;
