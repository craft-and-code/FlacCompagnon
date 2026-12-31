//! Evaluate independent quantizer steps in parallel lanes. Pooled scores
//! never mix the evidence count and the wider AAC localization count.
use super::{scalefactor_grid, PreparedSubband};
use crate::transcode::{aac_tables, mp3_tables, AacParams, Mp3Params};

pub(in crate::transcode) struct QuantizerGrid {
    deltas: Vec<f64>,
    uniform: bool,
    bias: f64,
}

impl QuantizerGrid {
    pub(in crate::transcode) fn aac(params: &AacParams) -> Self {
        let defaults = AacParams::default();
        Self {
            deltas: scalefactor_grid(params.delta_min, params.delta_max, params.scalefactors),
            bias: aac_tables::SF_BIAS,
            uniform: params.scalefactors == 64
                && params.delta_min == defaults.delta_min
                && params.delta_max == defaults.delta_max,
        }
    }

    pub(in crate::transcode) fn mp3(params: &Mp3Params) -> Self {
        let defaults = Mp3Params::default();
        Self {
            deltas: scalefactor_grid(params.delta_min, params.delta_max, params.scalefactors),
            bias: mp3_tables::SF_BIAS,
            uniform: params.scalefactors == 8
                && params.delta_min == defaults.delta_min
                && params.delta_max == defaults.delta_max,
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
            if !sub.prepare_with(coeffs, self.bias, |x| {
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
        if !sub.prepare(coeffs, self.bias) {
            return [0; 2];
        }
        if self.uniform && sub.sf_max.abs() <= 128. && coeffs.len() <= 1024 {
            if let Some(hits) = self.uniform_counts(sub, tau, false) {
                return hits;
            }
        }
        sub.grid_counts(&self.deltas, self.bias, tau)
    }

    fn uniform_counts(
        &self,
        sub: &PreparedSubband,
        tau: f64,
        approximate_power: bool,
    ) -> Option<[usize; 2]> {
        let mut hits = [0; 2];
        let inv = 1. / sub.mag34.len() as f64;
        // A uniform delta grid gives a geometric progression. Advance
        // eight factors together so consecutive blocks are independent
        // of the number of coefficients in the band.
        let stride = (-3. / 16. * ((self.deltas[1] - self.deltas[0]) * sub.sf_max)).exp2();
        let mut factors = [sub.factor(self.deltas[0], self.bias); 8];
        for i in 1..8 {
            factors[i] = factors[i - 1] * stride;
        }
        let block_stride = stride.powi(8);
        let mut squared_norm = None;
        for ds in self.deltas.as_chunks::<8>().0 {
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
            let block = factors;
            factors = factors.map(|f| f * block_stride);
            // Most blocks have no hit. A single conservative bound covers
            // every lane. The zero-cell guard matters only for a hit.
            let reject = tau + rounding_bound(max_peak);
            if errors
                .iter()
                .fold(true, |all, &sum| all & (sum * inv > reject))
            {
                continue;
            }
            for i in 0..8 {
                let peak = sub.peak34 * block[i];
                let mean = errors[i] * inv;
                let bound = rounding_bound(peak);
                if (mean - tau).abs() <= bound || (peak - 0.5).abs() <= bound {
                    if approximate_power {
                        return None;
                    }
                    let exact = sub.grid_counts(&ds[i..=i], self.bias, tau);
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
// |sf_max| <= 128, at most 63 strides and 1024 terms, this covers rounding in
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
