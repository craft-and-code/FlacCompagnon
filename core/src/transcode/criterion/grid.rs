//! Evaluate independent quantizer steps in parallel lanes. Pooled scores
//! never mix the evidence count and the wider AAC localization count.
use super::{scalefactor_grid, PreparedSubband};
use crate::transcode::aac_tables::SF_BIAS;

pub(in crate::transcode) struct AacGrid {
    deltas: Vec<f64>,
    uniform: bool,
}

impl AacGrid {
    pub(in crate::transcode) fn new(min: f64, max: f64, n: usize) -> Self {
        let defaults = crate::transcode::AacParams::default();
        Self {
            deltas: scalefactor_grid(min, max, n),
            uniform: n == 64
                && min == defaults.delta_min
                && max == defaults.delta_max
                && n == defaults.scalefactors,
        }
    }
    pub(in crate::transcode) fn len(&self) -> usize {
        self.deltas.len()
    }

    pub(in crate::transcode) fn count_band(
        &self,
        sub: &mut PreparedSubband,
        coeffs: &[f64],
        tau: f64,
    ) -> [usize; 2] {
        if self.uniform && coeffs.len() <= 1024 {
            // Square roots give x^(3/4) without a general libm power.
            // Recompute the original band if an error or the zero-cell
            // guard comes close enough for rounding to affect a count.
            if !sub.prepare_with(coeffs, SF_BIAS, |x| {
                let root = x.sqrt();
                root * root.sqrt()
            }) {
                return [0; 2];
            }
            if sub.sf_max.abs() <= 128. {
                if let Some(hits) = self.uniform_counts(sub, tau, true) {
                    return hits;
                }
            }
        }
        if !sub.prepare(coeffs, SF_BIAS) {
            return [0; 2];
        }
        if self.uniform && sub.sf_max.abs() <= 128. && coeffs.len() <= 1024 {
            if let Some(hits) = self.uniform_counts(sub, tau, false) {
                return hits;
            }
        }
        sub.grid_counts(&self.deltas, SF_BIAS, tau)
    }

    fn uniform_counts(
        &self,
        sub: &PreparedSubband,
        tau: f64,
        approximate_power: bool,
    ) -> Option<[usize; 2]> {
        let mut hits = [0; 2];
        let inv = 1. / sub.mag34.len() as f64;
        // The default 64 deltas form an arithmetic progression, so their
        // factors form a geometric one. Anchor each block with an exact
        // exp2 and use at most seven products between anchors.
        let stride = (-3. / 16. * ((self.deltas[1] - self.deltas[0]) * sub.sf_max)).exp2();
        let mut squared_norm = None;
        for ds in self.deltas.as_chunks::<8>().0 {
            let mut factors = [sub.factor(ds[0], SF_BIAS); 8];
            for i in 1..8 {
                factors[i] = factors[i - 1] * stride;
            }
            let max_peak = sub.peak34 * factors[0].max(factors[7]);
            let errors = if max_peak < 0.5 - rounding_bound(max_peak) {
                // All scaled coefficients round to zero for this block of
                // factors. Their squared norm is shared by the eight trials.
                let norm = *squared_norm
                    .get_or_insert_with(|| sub.mag34.iter().map(|m| m * m).sum::<f64>());
                factors.map(|factor| norm * (factor * factor))
            } else {
                sub.residuals(factors)
            };
            for i in 0..8 {
                let peak = sub.peak34 * factors[i];
                let mean = errors[i] * inv;
                let bound = rounding_bound(peak);
                if (mean - tau).abs() <= bound || (peak - 0.5).abs() <= bound {
                    if approximate_power {
                        return None;
                    }
                    let exact = sub.grid_counts(&ds[i..=i], SF_BIAS, tau);
                    hits[0] += exact[0];
                    hits[1] += exact[1];
                } else if mean < tau {
                    hits[0] += usize::from(peak >= 0.5);
                    hits[1] += 1;
                }
            }
        }
        Some(hits)
    }
}

// Squared distance to the nearest integer is 1-Lipschitz. With
// |sf_max| <= 128 and at most 1024 terms, this bound covers rounding in
// the roots, the factor recurrence and the rearranged sum of squares.
// A close call uses the original power and accumulation.
fn rounding_bound(peak: f64) -> f64 {
    65536. * f64::EPSILON * (1. + peak)
}

impl PreparedSubband {
    fn factor(&self, delta: f64, bias: f64) -> f64 {
        (-3.0 / 16.0 * (delta * self.sf_max - bias)).exp2()
    }

    #[inline]
    fn residuals<const N: usize>(&self, factors: [f64; N]) -> [f64; N] {
        let mut sums = [0.; N];
        for &m in &self.mag34 {
            for i in 0..N {
                let x = m * factors[i];
                // At a half step both nearest integers give the same square.
                let err = x.round_ties_even() - x;
                sums[i] += err * err;
            }
        }
        sums
    }

    /// Count trials below the error limit with at least one nonzero cell.
    pub fn on_grid_count(&self, deltas: &[f64], bias: f64, tau: f64) -> usize {
        self.grid_counts(deltas, bias, tau)[0]
    }

    // Only the first count votes. The second may locate a grid even when
    // all coefficients round to zero, but must never assert a finding.
    pub(super) fn grid_counts(&self, deltas: &[f64], bias: f64, tau: f64) -> [usize; 2] {
        let mut hits = [0; 2];
        if self.mag34.is_empty() {
            return hits;
        }
        let inv = 1. / self.mag34.len() as f64;
        let mut offer = |factor: f64, sum: f64| {
            if factor.is_finite() && sum * inv < tau {
                hits[0] += usize::from(self.peak34 * factor >= 0.5);
                hits[1] += 1;
            }
        };
        let (blocks, tail) = deltas.as_chunks::<8>();
        for block in blocks {
            let f = block.map(|d| self.factor(d, bias));
            for (factor, sum) in f.into_iter().zip(self.residuals(f)) {
                offer(factor, sum);
            }
        }
        for &d in tail {
            let f = self.factor(d, bias);
            offer(f, self.residuals([f])[0]);
        }
        hits
    }
}
