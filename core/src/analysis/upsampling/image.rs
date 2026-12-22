//! A 2:1 interpolator can leave a faint reversed copy of the bass near
//! Nyquist. Independent ultrasonic noise does not track the complex phase
//! of the corresponding low frequencies from window to window.

use super::edge::{Power, BANDS, WIDTH};
use rustfft::num_complex::Complex;

// Only inspect the outer eighth of the spectrum. This leaves the entire
// transition and most of the stopband untouched for the half-rate search.
const NYQUIST: usize = BANDS * WIDTH;
const BINS: usize = NYQUIST / 8;
// Reject anything louder than a millionth of the source power (−60 dB).
// See docs/upsampling.md for the calibration and phase controls.
const MAX_GAIN: f64 = 1e-6;

#[derive(Clone, Copy, Default)]
struct Pair {
    low: f64,
    high: f64,
    cross: Complex<f64>,
    phase: Complex<f64>,
    source_phase: Complex<f64>,
}

#[derive(Clone, Copy, Default)]
struct Sample {
    power: f64,
    direction: Complex<f64>,
}

fn unit(value: Complex<f64>) -> Complex<f64> {
    let magnitude = value.norm_sqr().sqrt();
    if magnitude > 0.0 {
        value / magnitude
    } else {
        Complex::default()
    }
}

impl Pair {
    fn observe(&mut self, low: Complex<f64>, high: Complex<f64>) -> Sample {
        // The image is conjugated, so multiply without conjugating it again.
        // Our sampling grid advances by even numbers of PCM frames.
        let product = low * high;
        let phase = unit(product);
        let power = high.norm_sqr();
        self.low += low.norm_sqr();
        self.high += power;
        self.cross += product;
        self.phase += phase;
        self.source_phase += unit(low);
        Sample {
            power,
            direction: if power <= MAX_GAIN * low.norm_sqr() {
                phase
            } else {
                Complex::default()
            },
        }
    }

    fn direction(self, count: f64) -> Option<Complex<f64>> {
        // Require 80% explained power AND phase agreement across quiet
        // windows. One transient can dominate the energy-weighted test.
        // A stationary pair of tones has no phase variation to track.
        (self.high > 0.0
            && self.high <= self.low * MAX_GAIN
            && self.cross.norm_sqr() >= 0.8 * self.low * self.high
            && self.phase.norm_sqr() >= (0.7 * count).powi(2)
            && self.source_phase.norm_sqr() <= (0.5 * count).powi(2))
        .then(|| unit(self.cross))
    }
}

impl Sample {
    fn residual(self, direction: Option<Complex<f64>>) -> f64 {
        // Even in a coherent bin, keep an unrelated peak or a phase
        // departure of more than 30 degrees in this particular window.
        if direction.is_some_and(|d| (self.direction * d.conj()).re >= 3.0_f64.sqrt() / 2.0) {
            0.0
        } else {
            self.power
        }
    }
}

pub(super) struct Mirror {
    pairs: [Pair; BINS],
    upper: Vec<[Sample; BINS]>,
}

impl Default for Mirror {
    fn default() -> Self {
        Self {
            pairs: [Pair::default(); BINS],
            upper: Vec::new(),
        }
    }
}

impl Mirror {
    pub fn observe(&mut self, spectrum: &[Complex<f64>]) {
        let mut upper = [Sample::default(); BINS];
        for (i, (sample, pair)) in upper.iter_mut().zip(&mut self.pairs).enumerate() {
            let bin = i + 1;
            *sample = pair.observe(spectrum[bin], spectrum[NYQUIST - bin]);
        }
        self.upper.push(upper);
    }

    pub fn exclude(&self, windows: &mut [Power]) -> bool {
        // Short signals inflate coherence estimates. A single tapered
        // sinusoid also spans several bins. Require at least 16 windows
        // and two full bands' worth of independent frequency pairs.
        let count = self.upper.len();
        if count < 16 {
            return false;
        }
        let directions = self.pairs.map(|pair| pair.direction(count as f64));
        if directions.iter().flatten().count() < 2 * WIDTH {
            return false;
        }
        for (power, upper) in windows.iter_mut().zip(&self.upper) {
            // Re-sum the retained bins instead of subtracting nearly equal
            // powers. Keep the original bandwidth and the independent peaks.
            for (i, band) in power.iter_mut().rev().take(BINS / WIDTH).enumerate() {
                let start = i * WIDTH;
                *band = (start..start + WIDTH)
                    .map(|j| upper[j].residual(directions[j]))
                    .sum::<f64>()
                    / WIDTH as f64;
            }
        }
        true
    }
}
