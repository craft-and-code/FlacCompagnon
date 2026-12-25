//! Look for a populated passband, a steep transition and a sustained stopband
//! in one channel. A frequency boundary is measured relative to
//! its local shoulder so a quiet master can have the same edge as a loud one.

use super::{Mdct, AAC_N, WINDOW};
use crate::analysis::analyzer::CLIP_THRESHOLD;

// Eight coefficients smooth individual MDCT nulls while keeping 375 Hz
// resolution at 96 kHz. At least twelve bands leave room for a shoulder.
// Reserving the top quarter leaves a measurable tail even after the transition.
pub(super) const WIDTH: usize = 8;
pub(super) const BANDS: usize = AAC_N / WIDTH;
pub(super) const MIN_EDGE: usize = 12;
pub(super) const MAX_EDGE: usize = BANDS * 3 / 4;
pub(super) const MIN_RATIO: f64 = MIN_EDGE as f64 / BANDS as f64;
pub(super) const MAX_RATIO: f64 = MAX_EDGE as f64 / BANDS as f64;

// Project guard bands, see docs/upsampling.md. In the 260-WAV calibration
// set, ordinary conversions dropped ~60 dB locally vs ~18 dB on native
// gradual filters. Clipped conversions dropped ~25 dB with a much louder
// residual. Only a separate clipping measurement can admit the latter.
const NORMAL_DROP: f64 = 32.0;
pub(super) const NORMAL_DEPTH: f64 = 40.0;
const NORMAL_PEAK_DEPTH: f64 = 24.0;
const CLIPPED_DROP: f64 = 18.0;
pub(super) const CLIPPED_DEPTH: f64 = 20.0;
const CLIPPED_PEAK_DEPTH: f64 = 12.0;

pub(super) type Power = [f64; BANDS];
pub(super) const MAX_GAP: f64 = 15.0;
// A half-amplitude crossing marks the start of the filter transition.
pub(super) const CROSSING_DB: f64 = 6.0;
// Minimum local fall used for window support (docs/upsampling.md).
pub(super) const FRAME_STEP: f64 = 12.0;

pub(super) fn shoulder(band: usize) -> std::ops::Range<usize> {
    band * 3 / 4..band * 9 / 10
}

pub(super) fn tail_start(band: usize) -> usize {
    (band * 6 + 2) / 5
}

pub(super) struct Residual {
    pub depth: f64,
    peak_depth: f64,
}

impl Residual {
    pub fn measure(power: &Power, levels: &Power, reference: f64, start: usize) -> Self {
        // Bound the loudest band separately so quiet bins cannot hide a spur.
        Self {
            depth: reference - db(mean(&power[start..])),
            peak_depth: reference - peak(&levels[start..]),
        }
    }

    pub fn isolated(&self, drop: f64) -> bool {
        drop >= NORMAL_DROP && self.peak_depth >= NORMAL_PEAK_DEPTH
    }

    pub fn quiet(&self, drop: f64) -> bool {
        self.depth >= NORMAL_DEPTH && self.isolated(drop)
    }
}

#[derive(Clone, Copy)]
pub(super) struct Edge {
    pub band: f64,
    pub residual_db: f64,
}

impl Edge {
    pub fn ratio(&self) -> f64 {
        self.band / BANDS as f64
    }
}

pub(super) fn db(power: f64) -> f64 {
    // Limit log(0) well below the precision of the decoded PCM.
    10.0 * power.max(1e-30).log10()
}

pub(super) fn mean(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

pub(super) fn peak(values: &[f64]) -> f64 {
    values.iter().copied().fold(f64::NEG_INFINITY, f64::max)
}

/// Clipping removes a positive excess at positive peaks and a negative one
/// at negative peaks. Beyond a true band limit the remaining coefficients
/// should therefore oppose the transform of the signed full-scale samples.
fn clipping_mask(input: &[f32]) -> Option<[f32; AAC_N]> {
    let mut impulses = [0.0; WINDOW];
    let mut count = 0;
    for (pulse, &sample) in impulses.iter_mut().zip(input) {
        if (CLIP_THRESHOLD..=1.0).contains(&sample.abs()) {
            *pulse = sample.signum();
            count += 1;
        }
    }
    // Require repeated peaks (1% of the window), never an isolated transient.
    if count * 100 < WINDOW {
        return None;
    }
    let mut mask = [0.0; AAC_N];
    Mdct::shared().forward(&impulses, &mut mask);
    Some(mask)
}

fn clipping_matches(tail: &[f32], mask: &[f32]) -> bool {
    let (mut signal, mut pulses, mut dot) = (0.0, 0.0, 0.0);
    for (&x, &y) in tail.iter().zip(mask) {
        let (x, y) = (f64::from(x), f64::from(y));
        signal += x * x;
        pulses += y * y;
        dot += x * y;
    }
    // Median normalized projections in the clipped controls were −0.59
    // to −0.77. A zero-energy mask cannot corroborate a residual.
    let norm = (signal * pulses).sqrt();
    norm > 0.0 && dot <= -0.45 * norm
}

pub(super) fn locate(input: &[f32], coefficients: &[f32; AAC_N]) -> Option<Edge> {
    let mut power = [0.0; BANDS];
    for (p, bins) in power.iter_mut().zip(coefficients.as_chunks::<WIDTH>().0) {
        *p = bins.iter().map(|&x| f64::from(x).powi(2)).sum::<f64>() / WIDTH as f64;
    }
    let levels = power.map(db);
    let strongest = peak(&levels);
    let mask = std::cell::OnceCell::new();
    for band in (MIN_EDGE..=MAX_EDGE).rev() {
        // Use the geometric mean across 75–90% of the trial frequency.
        // Require broad support within 48 dB of the peak, excluding deep
        // holes (>15 dB below the shoulder) and isolated spectral lines.
        let shoulder = &levels[shoulder(band)];
        let reference = mean(shoulder);
        if reference < strongest - 48.0 || shoulder.iter().any(|&v| v < reference - MAX_GAP) {
            continue;
        }
        // Bracket a −6 dB crossing, smoothing over ~5% on either side.
        // All slice bounds follow from MIN_EDGE..=MAX_EDGE above.
        let span = band.div_ceil(20).max(2);
        let before = mean(&levels[band - span..band]);
        let after = mean(&levels[band..band + span]);
        let threshold = reference - CROSSING_DB;
        if before <= threshold || after > threshold {
            continue;
        }
        // Interpolate between the centres of the two spans. Using the last
        // qualifying band boundary systematically overestimates the edge.
        let position = (before - threshold) / (before - after);
        let crossing = band as f64 + (position - 0.5) * span as f64;
        if !(MIN_RATIO..=MAX_RATIO).contains(&(crossing / BANDS as f64)) {
            continue;
        }
        let start = (band * 11 + 5) / 10;
        let stop = tail_start(band);
        let drop = reference - mean(&levels[start..stop]);
        let residual = Residual::measure(&power, &levels, reference, stop);
        if !residual.quiet(drop) {
            if drop < CLIPPED_DROP
                || residual.depth < CLIPPED_DEPTH
                || residual.peak_depth < CLIPPED_PEAK_DEPTH
            {
                continue;
            }
            let first = stop * WIDTH;
            let Some(pulses) = mask.get_or_init(|| clipping_mask(input)) else {
                continue;
            };
            if !clipping_matches(&coefficients[first..], &pulses[first..]) {
                continue;
            }
        }
        return Some(Edge {
            band: crossing,
            residual_db: -residual.depth,
        });
    }
    None
}
