//! Spectral helpers: averaging accumulated power into a dB spectrum, detecting
//! the content cutoff frequency, and measuring how sharp that cutoff is.
//!
//! The cutoff uses a floor relative to the strongest spectral bin. Channel
//! powers are combined before conversion to dB, preserving opposite polarity.
//! The band edge can inform a bitrate estimate. The Transcoded verdict
//! comes from codec quantization evidence, independently of this cutoff.
//! Keep windowing, power scaling and edge measurements together because
//! splitting them would hide the common bin and normalization conventions.

use rustfft::{num_complex::Complex, Fft, FftPlanner};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

// Retain the cutoff measurement's ~5.4 Hz resolution at 44.1 kHz.
pub(crate) const FFT_SIZE: usize = 8192;

/// A single interleaved window and one reusable transform across all channels.
pub(super) struct SpectrumMeter {
    channels: usize,
    fft: Arc<dyn Fft<f32>>,
    hann: Vec<f32>,
    samples: Vec<f32>,
    buffer: Vec<Complex<f32>>,
    scratch: Vec<Complex<f32>>,
    power: Vec<f64>,
    transforms: u64,
    window_start_power: f64,
}

impl SpectrumMeter {
    pub(super) fn new(channels: usize) -> Self {
        let fft = FftPlanner::new().plan_fft_forward(FFT_SIZE);
        Self {
            channels,
            scratch: vec![Complex::default(); fft.get_inplace_scratch_len()],
            fft,
            hann: (0..FFT_SIZE)
                .map(|n| {
                    (std::f32::consts::PI * n as f32 / (FFT_SIZE as f32 - 1.0))
                        .sin()
                        .powi(2)
                })
                .collect(),
            samples: Vec::with_capacity(FFT_SIZE),
            buffer: vec![Complex::default(); FFT_SIZE],
            power: vec![0.0; FFT_SIZE / 2 + 1],
            transforms: 0,
            window_start_power: 0.0,
        }
    }

    pub(super) fn push_frame(&mut self, samples: &[f32]) {
        self.samples.extend_from_slice(samples);
        if self.samples.len() == FFT_SIZE * self.channels {
            // Hann's first coefficient is zero. Keep the energy it erases
            // in case no sample elsewhere produces a measurable spectrum.
            self.window_start_power += self
                .samples
                .iter()
                .take(self.channels)
                .map(|&sample| f64::from(sample).powi(2))
                .sum::<f64>();
            self.process_window();
        }
    }

    fn process_window(&mut self) {
        // Summing samples first would erase any band with opposite polarity.
        // Pool linear powers before normalization so quiet channels retain
        // their actual weight relative to the rest of the recording.
        for channel in 0..self.channels {
            let input = self.samples.iter().skip(channel).step_by(self.channels);
            for ((bin, &weight), &sample) in self.buffer.iter_mut().zip(&self.hann).zip(input) {
                *bin = Complex::new(sample * weight, 0.0);
            }
            self.fft
                .process_with_scratch(&mut self.buffer, &mut self.scratch);
            for (power, bin) in self.power.iter_mut().zip(&self.buffer) {
                *power += f64::from(bin.re).powi(2) + f64::from(bin.im).powi(2);
            }
            self.transforms += 1;
        }
        self.samples.clear();
    }

    pub(super) fn finish(mut self, sample_rate: u32) -> (Vec<f32>, Option<f64>) {
        // Preserve the full-window estimator whenever it observed energy.
        // If only the tail has sound, taper the actual audio *before* padding.
        // Half-sample offsets keep a single remaining sample observable.
        if !self.samples.is_empty() && self.power.iter().all(|&p| p == 0.0) {
            let frames = self.samples.len() / self.channels;
            for (i, weight) in self.hann.iter_mut().take(frames).enumerate() {
                *weight = (std::f32::consts::PI * (i as f32 + 0.5) / frames as f32)
                    .sin()
                    .powi(2);
            }
            self.samples.resize(FFT_SIZE * self.channels, 0.0);
            self.process_window();
        }
        // A lone impulse in a window contributes the same power to every
        // bin. Recover that response if windowing erased all signal energy.
        if self.window_start_power > 0.0 && self.power.iter().all(|&p| p == 0.0) {
            self.power.fill(self.window_start_power);
        }
        (
            average_to_db(&self.power, self.transforms),
            rolloff_85_hz(&self.power, sample_rate),
        )
    }
}

fn rolloff_85_hz(power: &[f64], sample_rate: u32) -> Option<f64> {
    let nyquist_bin = power.len().checked_sub(1)?;
    if nyquist_bin == 0 || sample_rate == 0 {
        return None;
    }
    // Interior bins have a conjugate partner. DC and Nyquist occur only once.
    let one_sided_power = || {
        power.iter().enumerate().map(|(bin, &value)| {
            if bin == 0 || bin == nyquist_bin {
                value
            } else {
                2.0 * value
            }
        })
    };
    let total: f64 = one_sided_power().sum();
    if !total.is_finite() || total <= 0.0 {
        return None;
    }
    let threshold = 0.85 * total;
    let mut cumulative = 0.0;
    let bin = one_sided_power().position(|power| {
        cumulative += power;
        cumulative >= threshold
    })?;
    Some(bin as f64 * f64::from(sample_rate) / (2.0 * nyquist_bin as f64))
}

/// Level, in dB relative to the spectral peak, above which a bin is treated as
/// carrying real content rather than noise / encoder dead-zone.
pub const CONTENT_FLOOR_DB: f32 = -90.0;

/// Convert accumulated per-bin power into an averaged magnitude spectrum in dB,
/// normalized so the strongest bin sits at 0 dB.
pub fn average_to_db(power_acc: &[f64], window_count: u64) -> Vec<f32> {
    if window_count == 0 || power_acc.is_empty() {
        return vec![f32::NEG_INFINITY; power_acc.len()];
    }
    let n = window_count as f64;
    let mag: Vec<f64> = power_acc.iter().map(|p| (p / n).sqrt()).collect();
    let peak = mag.iter().cloned().fold(0.0f64, f64::max).max(1e-30);
    mag.iter()
        .map(|m| (20.0 * (m / peak).max(1e-12).log10()) as f32)
        .collect()
}

/// Detect the content cutoff frequency.
///
/// Returns `(cutoff_hz, cutoff_ratio)` where `cutoff_ratio = cutoff / Nyquist`.
pub fn detect_cutoff(spectrum_db: &[f32], sample_rate: u32, fft_size: usize) -> (f64, f64) {
    cutoff_at_floor(spectrum_db, sample_rate, fft_size, CONTENT_FLOOR_DB)
}

pub(super) fn cutoff_at_floor(
    spectrum_db: &[f32],
    sample_rate: u32,
    fft_size: usize,
    floor_db: f32,
) -> (f64, f64) {
    let nyquist = sample_rate as f64 / 2.0;
    let n_bins = spectrum_db.len();
    if n_bins < 8 || sample_rate == 0 {
        return (nyquist, 1.0);
    }
    let bin_hz = sample_rate as f64 / fft_size as f64;
    let smoothed = moving_average(spectrum_db, 5);

    // Highest frequency bin still carrying content.
    let mut cutoff_bin = 0usize;
    for bin in (0..n_bins).rev() {
        if smoothed[bin] > floor_db {
            cutoff_bin = bin;
            break;
        }
    }

    let cutoff_hz = (cutoff_bin as f64 * bin_hz).min(nyquist);
    let cutoff_ratio = if nyquist > 0.0 {
        cutoff_hz / nyquist
    } else {
        0.0
    };
    (cutoff_hz, cutoff_ratio)
}

/// Measure the sharpness of the cutoff.
///
/// Returns `(cliff_db, above_db)`:
/// * `above_db` — mean level in the ~3 kHz band just above the cutoff (the
///   suspected dead zone). `NEG_INFINITY` if the cutoff is at Nyquist.
/// * `cliff_db` — how far the level drops from just below the cutoff to just
///   above it (positive == a drop). `0.0` when there is no band above.
pub fn cutoff_context(
    spectrum_db: &[f32],
    sample_rate: u32,
    fft_size: usize,
    cutoff_hz: f64,
) -> (f32, f32) {
    let nyquist = sample_rate as f64 / 2.0;
    if spectrum_db.len() < 8 || sample_rate == 0 {
        return (0.0, f32::NEG_INFINITY);
    }
    let smoothed = moving_average(spectrum_db, 5);
    let band = 3000.0;

    let above = band_mean_db(
        &smoothed,
        sample_rate,
        fft_size,
        cutoff_hz,
        (cutoff_hz + band).min(nyquist),
    );
    let below = band_mean_db(
        &smoothed,
        sample_rate,
        fft_size,
        (cutoff_hz - band).max(0.0),
        cutoff_hz,
    );

    let cliff = if above.is_finite() && below.is_finite() {
        below - above
    } else {
        0.0
    };
    (cliff, above)
}

/// The band edge a bitrate estimate reads: where the content stops, and how
/// abruptly.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BandEdge {
    /// Frequency of the edge, in Hz.
    pub hz: f64,
    /// Fall in mean spectral level across the edge, in dB.
    pub drop_db: f32,
}

/// Level drop across `edge_hz`: the mean from 6% to 2% below it minus the
/// mean from 2% to 6% above it.
///
/// The bands scale with the frequency so the drop measures a slope in
/// dB/octave: their centres are 0.115 octave apart wherever the edge is. That
/// separates an encoder's lowpass from treble that merely fades, which
/// [`cutoff_context`]'s fixed 3 kHz bands do not: over 3 kHz a dark recording
/// falls far enough to look like a cliff. The 2% gap skips the transition
/// band of the filter itself. `0.0` when no band is left above the edge.
pub(crate) fn edge_drop(
    spectrum_db: &[f32],
    sample_rate: u32,
    fft_size: usize,
    edge_hz: f64,
) -> f32 {
    let nyquist = f64::from(sample_rate) / 2.0;
    if spectrum_db.len() < 8 || sample_rate == 0 || edge_hz * 1.02 >= nyquist {
        return 0.0;
    }
    let mean = |lo: f64, hi: f64| {
        band_mean_db(
            spectrum_db,
            sample_rate,
            fft_size,
            edge_hz * lo,
            (edge_hz * hi).min(nyquist),
        )
    };
    let (below, above) = (mean(0.94, 0.98), mean(1.02, 1.06));
    if below.is_finite() && above.is_finite() {
        below - above
    } else {
        0.0
    }
}

/// Mean of the finite dB values in the `[f_lo, f_hi]` band. `NEG_INFINITY` if
/// the band spans no bins.
fn band_mean_db(
    spectrum_db: &[f32],
    sample_rate: u32,
    fft_size: usize,
    f_lo: f64,
    f_hi: f64,
) -> f32 {
    let n = spectrum_db.len();
    let to_bin = |f: f64| ((f * fft_size as f64 / sample_rate as f64).round() as usize).min(n - 1);
    let lo = to_bin(f_lo);
    let hi = to_bin(f_hi);
    if hi <= lo {
        return f32::NEG_INFINITY;
    }
    let mut sum = 0.0f32;
    let mut cnt = 0u32;
    for &v in &spectrum_db[lo..=hi] {
        if v.is_finite() {
            sum += v;
            cnt += 1;
        }
    }
    if cnt > 0 {
        sum / cnt as f32
    } else {
        f32::NEG_INFINITY
    }
}

fn moving_average(data: &[f32], radius: usize) -> Vec<f32> {
    if radius == 0 {
        return data.to_vec();
    }
    let n = data.len();
    let mut out = vec![0.0f32; n];
    for i in 0..n {
        let lo = i.saturating_sub(radius);
        let hi = (i + radius + 1).min(n);
        let mut sum = 0.0f32;
        let mut cnt = 0u32;
        for &v in &data[lo..hi] {
            if v.is_finite() {
                sum += v;
                cnt += 1;
            }
        }
        out[i] = if cnt > 0 { sum / cnt as f32 } else { data[i] };
    }
    out
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/spectrum.rs"]
mod tests;
