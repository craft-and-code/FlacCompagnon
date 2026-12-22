//! A channel's time-averaged power spectrum can expose a persistent filter
//! even when the treble is far below the peak in every individual frame.

use super::coherence::{Floor, Profile, FLOOR_DEPTH};
use super::edge::{self, db, mean, Edge, Power, BANDS, MAX_EDGE, MIN_EDGE, WIDTH};
use super::WINDOW;
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::sync::Arc;

/// Reuse one FFT workspace across positions and channels. No channel power
/// survives here between calls.
pub(super) struct Transform {
    fft: Arc<dyn Fft<f64>>,
    weights: Vec<f64>,
    buffer: Vec<Complex<f64>>,
    scratch: Vec<Complex<f64>>,
}

impl Transform {
    pub fn new() -> Self {
        let fft = FftPlanner::new().plan_fft_forward(WINDOW);
        // A squared Hann suppresses leakage from loud bass into a quiet
        // stopband. Constant window gain cancels in the power ratios.
        let weights = (0..WINDOW)
            .map(|i| {
                (std::f64::consts::PI * i as f64 / WINDOW as f64)
                    .sin()
                    .powi(4)
            })
            .collect();
        Self {
            scratch: vec![Complex::default(); fft.get_inplace_scratch_len()],
            buffer: vec![Complex::default(); WINDOW],
            weights,
            fft,
        }
    }

    pub fn power(&mut self, input: &[f32], image: &mut super::image::Mirror) -> Power {
        for ((bin, weight), &x) in self.buffer.iter_mut().zip(&self.weights).zip(input) {
            *bin = Complex::new(f64::from(x) * weight, 0.0);
        }
        self.fft
            .process_with_scratch(&mut self.buffer, &mut self.scratch);
        image.observe(&self.buffer);
        let mut power = [0.0; BANDS];
        // Real PCM has conjugate symmetry. Exclude the Nyquist endpoint.
        for (band, bins) in power.iter_mut().zip(self.buffer.as_chunks::<WIDTH>().0) {
            *band = bins.iter().map(Complex::norm_sqr).sum::<f64>() / WIDTH as f64;
        }
        power
    }
}

fn average(windows: &[Power]) -> Power {
    let mut total = [0.0; BANDS];
    for window in windows {
        for (sum, p) in total.iter_mut().zip(window) {
            *sum += p;
        }
    }
    total.map(|sum| sum / windows.len() as f64)
}

// Project margins from the music and synthetic controls in docs/upsampling.md.
// Adjacent spans distinguish a cliff from a gradual slope. Per-frame support
// is weaker because a frame alone has much higher spectral variance.
const MAX_HEADROOM: f64 = 110.0;
const MIN_STEP: f64 = 18.0;
const FRAME_DEPTH: f64 = 24.0;

#[derive(Clone, Copy)]
struct Transition {
    band: usize,
    step: f64,
    reference: f64,
    depth: f64,
    strict: bool,
}

/// Keep the usual independent choice even if a steeper transition
/// needs confirmation from the other channels.
pub(super) fn locate(windows: &[Power]) -> (Option<(Edge, usize)>, Option<Profile>) {
    search(windows, None)
}

pub(super) fn half_rate(windows: &[Power]) -> Option<(Edge, usize)> {
    search(windows, Some(BANDS / 2)).0
}

fn tolerance(band: usize) -> usize {
    band.div_ceil(16).max(2)
}

fn search(
    windows: &[Power],
    image_centre: Option<usize>,
) -> (Option<(Edge, usize)>, Option<Profile>) {
    if windows.len() < super::MIN_MATCHES {
        return (None, None);
    }
    let power = average(windows);
    let levels = power.map(db);
    let strongest = edge::peak(&levels);
    let mut best: Option<Transition> = None;
    let mut strongest_drop: Option<Transition> = None;
    let mut borderline: Option<Transition> = None;
    for band in MIN_EDGE..=MAX_EDGE {
        // Use the same frequency tolerance as the local edge consensus.
        let span = tolerance(band);
        let after = mean(&levels[band..band + span]);
        let step = mean(&levels[band - span..band]) - after;
        if step < best.map_or(MIN_STEP, |d| d.step) {
            continue;
        }
        let shoulder = edge::shoulder(band);
        let reference = mean(&levels[shoulder.clone()]);
        if let Some(centre) = image_centre {
            let margin = tolerance(centre);
            // The steepest part of a finite filter can lie beyond the old
            // Nyquist limit. Its reference must still be below that limit,
            // and the transition must already be visible at the limit.
            if band < centre - margin
                || shoulder.end > centre
                || (band > centre + margin
                    && mean(&levels[centre..centre + margin]) > reference - edge::CROSSING_DB)
            {
                continue;
            }
        }
        let region = &levels[shoulder];
        if reference < strongest - MAX_HEADROOM
            || region.iter().any(|&v| reference - v > edge::MAX_GAP)
        {
            continue;
        }
        let strict = region.iter().all(|&v| v - reference <= edge::MAX_GAP);
        // A shared shape can explain a prominent band, never a hole.
        // Do not combine this exception with interpolation image removal.
        if !strict && image_centre.is_some() {
            continue;
        }
        let residual = edge::Residual::measure(&power, &levels, reference, edge::tail_start(band));
        let drop = Transition {
            band,
            step,
            reference,
            depth: residual.depth,
            strict,
        };
        if residual.quiet(reference - after) {
            if strict {
                best = Some(drop);
            }
            if strongest_drop.is_none_or(|d| d.step <= step) {
                strongest_drop = Some(drop);
            }
        } else if image_centre.is_none()
            && strict
            && residual.isolated(reference - after)
            && residual.depth >= FLOOR_DEPTH
            && borderline.is_none_or(|d| d.step <= step)
        {
            borderline = Some(drop);
        }
    }
    let independent = best.map(|d| measure(windows, d));
    // A borderline floor must never displace a qualifying transition.
    let profile = strongest_drop
        .or(borderline)
        .filter(|_| image_centre.is_none())
        .map(|d| {
            let candidate = independent
                .filter(|(edge, _)| edge.band == d.band as f64)
                .unwrap_or_else(|| measure(windows, d));
            let range = edge::shoulder(d.band).start..d.band + tolerance(d.band);
            Profile {
                shape: levels[range].iter().map(|v| v - d.reference).collect(),
                strict: d.strict,
                needs_floor: d.depth < edge::NORMAL_DEPTH,
                floor: Floor::measure(&power, windows, d.band, d.reference),
                candidate,
                active: windows.len(),
            }
        });
    (independent, profile)
}

fn measure(windows: &[Power], drop: Transition) -> (Edge, usize) {
    let band = drop.band;
    let span = tolerance(band);
    let tail = edge::tail_start(band);
    // One loud passage can dominate a linear average. Require independent
    // support at this exact position, even in quieter sections of the track.
    let matching = windows
        .iter()
        .filter(|p| {
            let level = |range: std::ops::Range<usize>| {
                let bins = &p[range];
                bins.iter().copied().map(db).sum::<f64>() / bins.len() as f64
            };
            level(band - span..band) - level(band..band + span) >= edge::FRAME_STEP
                && level(edge::shoulder(band)) - db(mean(&p[tail..])) >= FRAME_DEPTH
        })
        .count();
    (
        Edge {
            band: band as f64,
            residual_db: -drop.depth,
        },
        matching,
    )
}
