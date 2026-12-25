//! Track-wide PCM bandwidth evidence. The decoder need not know the final
//! length. Keep a regularly spaced grid of candidate windows, coarsening it
//! as the stream grows, and transform at most 240 positions per channel.
//! Compare the steepest drop in the average power spectrum with local
//! MDCT crossings, which can also identify clipped conversions.

mod average;
mod coherence;
mod edge;
mod image;

use super::mdct::{Mdct, AAC_N};
use edge::Edge;

const WINDOW: usize = 2 * AAC_N;
// Preserve the original four-hop cadence and its alignment on short tracks.
const PERIOD: usize = 4 * AAC_N;
const MAX_WINDOWS: usize = 240;
const MIN_MATCHES: usize = 3;
pub(super) const MIN_EDGE_FRACTION: f32 = 0.70;

/// The weakest persistence, highest edge and loudest residual
/// across active channels. Every active channel must pass.
#[derive(Default)]
pub(super) struct Evidence {
    pub cutoff_ratio: Option<f64>,
    pub dead_db: Option<f32>,
    pub dead_fraction: Option<f32>,
}

#[derive(Default)]
struct Channel {
    powers: Vec<edge::Power>,
    edges: Vec<Edge>,
    image: image::Mirror,
}

impl Channel {
    fn observe(
        &mut self,
        fft: &mut average::Transform,
        input: &[f32],
        coefficients: &[f32; AAC_N],
    ) {
        // Retain the original digital-silence guard. Tonal or wideband
        // windows are active even when they supply no credible edge.
        if !coefficients.iter().any(|c| c.abs() >= 1e-7) {
            return;
        }
        self.powers.push(fft.power(input, &mut self.image));
        if let Some(edge) = edge::locate(input, coefficients) {
            self.edges.push(edge);
        }
    }

    fn local_consensus(&mut self) -> Option<(Edge, usize)> {
        self.edges
            .sort_unstable_by(|a, b| a.band.total_cmp(&b.band));
        let band = self.edges.get(self.edges.len() / 2)?.band;
        let tolerance = (band / 16.0).max(2.0);
        let mut matching = 0;
        let mut residual = 0.0;
        for edge in &self.edges {
            if (edge.band - band).abs() <= tolerance {
                matching += 1;
                residual += edge.residual_db;
            }
        }
        Some((
            Edge {
                band,
                residual_db: residual / matching as f64,
            },
            matching,
        ))
    }

    fn include(mut self, evidence: &mut Evidence) -> Option<coherence::Profile> {
        let active = self.powers.len();
        // Keep one coherent measurement per channel. When both agree in
        // coverage, prefer the interpolated local crossing. Never add votes
        // from two different candidate frequencies or different channels.
        let (average, profile) = average::locate(&self.powers);
        let mut candidate = average
            .into_iter()
            .chain(self.local_consensus())
            .max_by_key(|(_, matching)| *matching);
        // Never reinterpret an already supported edge. Only a drop close to
        // half Nyquist can be corroborated by the 2:1 image geometry.
        let votes = candidate.as_ref().map_or(0, |(_, count)| *count);
        if (votes as f32 / active as f32) < MIN_EDGE_FRACTION
            && self.image.exclude(&mut self.powers)
        {
            if let Some(pair) = average::half_rate(&self.powers).filter(|(_, n)| *n > votes) {
                candidate = Some(pair);
            }
        }
        evidence.include(candidate, active);
        profile
    }
}

impl Evidence {
    fn supported(&self) -> bool {
        self.dead_fraction.is_some_and(|f| f >= MIN_EDGE_FRACTION)
    }

    fn include(&mut self, candidate: Option<(Edge, usize)>, active: usize) {
        let mut fraction = 0.0;
        if let Some((edge, matching)) = candidate.filter(|(_, n)| *n >= MIN_MATCHES) {
            fraction = matching as f32 / active as f32;
            self.cutoff_ratio = Some(self.cutoff_ratio.unwrap_or(0.0).max(edge.ratio()));
            self.dead_db = Some(
                self.dead_db
                    .unwrap_or(f32::NEG_INFINITY)
                    .max(edge.residual_db as f32),
            );
        }
        self.dead_fraction = Some(self.dead_fraction.unwrap_or(1.0).min(fraction));
    }
}

pub(super) fn valid_edge(ratio: f64, residual_db: f32) -> bool {
    (edge::MIN_RATIO..=edge::MAX_RATIO).contains(&ratio)
        && residual_db.is_finite()
        && residual_db <= -(edge::CLIPPED_DEPTH as f32)
}

// Within the shared floor margin the residual alone cannot distinguish
// clipping from a quiet channel. Only stronger residuals require the mask.
pub(super) fn requires_clipping(db: f32) -> bool {
    db > -(coherence::FLOOR_DEPTH as f32)
}

/// Keep time positions common to all channels, including the latest complete
/// candidate even when it falls between grid points.
struct Windows {
    grid: Vec<Vec<f32>>,
    latest: Vec<f32>,
    count: u64,
    stride: u64,
}

impl Windows {
    fn new() -> Self {
        Self {
            grid: Vec::new(),
            latest: Vec::new(),
            count: 0,
            stride: 1,
        }
    }

    fn take(&mut self, window: &mut Vec<f32>) {
        if self.count.is_multiple_of(self.stride) {
            // Doubling the spacing leaves at least MAX_WINDOWS positions.
            // Retaining the even indices preserves the very first window.
            if self.grid.len() == 2 * MAX_WINDOWS {
                let mut keep = false;
                self.grid.retain(|_| {
                    keep = !keep;
                    keep
                });
                self.stride *= 2;
            }
            self.grid.push(std::mem::take(window));
            self.latest.clear();
        } else {
            std::mem::swap(window, &mut self.latest);
            window.clear();
        }
        self.count += 1;
    }

    fn selected(mut self) -> Vec<Vec<f32>> {
        if !self.latest.is_empty() {
            self.grid.push(self.latest);
        }
        let len = self.grid.len();
        if len <= MAX_WINDOWS {
            return self.grid;
        }
        // Round to the nearest grid point, keeping both endpoints.
        (0..MAX_WINDOWS)
            .filter_map(|i| {
                let index = (i * (len - 1) + (MAX_WINDOWS - 1) / 2) / (MAX_WINDOWS - 1);
                self.grid.get_mut(index).map(std::mem::take)
            })
            .collect()
    }
}

pub(super) struct UpsamplingMeter {
    channels: usize,
    position: usize,
    current: Vec<f32>,
    windows: Windows,
}

impl UpsamplingMeter {
    pub(super) fn new(channels: usize) -> Self {
        Self {
            channels,
            position: 0,
            current: Vec::new(),
            windows: Windows::new(),
        }
    }

    pub(super) fn push_frame(&mut self, samples: &[f32]) {
        if self.position == PERIOD - WINDOW {
            self.current.reserve_exact(WINDOW * self.channels);
        }
        if self.position >= PERIOD - WINDOW {
            self.current.extend_from_slice(samples);
        }
        self.position += 1;
        if self.position == PERIOD {
            self.windows.take(&mut self.current);
            self.position = 0;
        }
    }

    pub(super) fn finish(self) -> Evidence {
        let mut evidence = Evidence::default();
        let windows = self.windows.selected();
        if windows.is_empty() {
            return evidence;
        }
        let mdct = Mdct::shared();
        let mut fft = average::Transform::new();
        let mut input = vec![0.0; WINDOW];
        let mut coefficients = [0.0; AAC_N];
        let mut profiles = Vec::new();
        for channel in 0..self.channels {
            let mut stats = Channel::default();
            for window in &windows {
                let samples = window.iter().skip(channel).step_by(self.channels);
                for (value, sample) in input.iter_mut().zip(samples) {
                    *value = *sample;
                }
                // A digital-silence window would produce exactly zero coefficients.
                if input.iter().all(|&sample| sample == 0.0) {
                    continue;
                }
                mdct.forward(&input, &mut coefficients);
                stats.observe(&mut fft, &input, &coefficients);
            }
            if !stats.powers.is_empty() {
                profiles.push(stats.include(&mut evidence));
            }
        }
        coherence::resolve(evidence, &profiles)
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/analysis/upsampling/mod.rs"]
mod tests;
