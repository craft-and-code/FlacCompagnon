//! Modified Discrete Cosine Transform (MDCT) with a sine (Princen–Bradley)
//! window — the transform AAC uses for its "long" blocks.
//!
//! Used by the PCM upsampling check to measure how often a channel has a
//! persistent high-frequency transition. Lossy-codec detection uses its own transform.
//!
//! The transform is implemented directly from its definition (O(N²) per frame).
//! That is trivially correct — no FFT-twiddle subtleties to get wrong — and the
//! detector only analyzes a bounded number of frames, so it stays fast. The
//! cosine basis is built once and shared across all files.
//!
//! Definition (input length `2N`, output length `N`):
//! `X[k] = Σ_{n=0}^{2N-1} w[n]·x[n]·cos[ (π/N)·(n + ½ + N/2)·(k + ½) ]`

use std::sync::OnceLock;

/// AAC long-block size (number of MDCT coefficients).
pub const AAC_N: usize = 1024;

static SHARED: OnceLock<Mdct> = OnceLock::new();

/// A precomputed MDCT of a fixed size.
pub struct Mdct {
    n: usize,
    /// Sine analysis window, length `2N`.
    window: Vec<f32>,
    /// Cosine basis, row-major `[k][t]`, length `N * 2N`.
    cos: Vec<f32>,
}

impl Mdct {
    /// Build an MDCT of output size `n` (input frames are `2n` samples).
    pub fn new(n: usize) -> Self {
        let len = 2 * n;
        let window: Vec<f32> = (0..len)
            .map(|t| ((std::f32::consts::PI / len as f32) * (t as f32 + 0.5)).sin())
            .collect();
        // Large f32 phase arguments add a spurious floor in the upper
        // bands. Compute the basis in f64 once, keep the hot loop in f32.
        let n0 = n as f64 / 2.0 + 0.5;
        let mut cos = vec![0.0f32; n * len];
        let scale = std::f64::consts::PI / n as f64;
        for k in 0..n {
            let base = k * len;
            let kf = k as f64 + 0.5;
            for t in 0..len {
                cos[base + t] = (scale * (t as f64 + n0) * kf).cos() as f32;
            }
        }
        Self { n, window, cos }
    }

    /// The shared AAC-sized (`N = 1024`) MDCT, built once on first use.
    pub fn shared() -> &'static Mdct {
        SHARED.get_or_init(|| Mdct::new(AAC_N))
    }

    /// The transform size `N` this instance was built for (half the input
    /// frame length).
    pub fn n(&self) -> usize {
        self.n
    }

    /// Transform one `2N`-sample `frame` into `out` (`N` coefficients).
    pub fn forward(&self, frame: &[f32], out: &mut [f32]) {
        let len = 2 * self.n;
        debug_assert_eq!(frame.len(), len);
        debug_assert_eq!(out.len(), self.n);
        for (k, out_k) in out.iter_mut().enumerate() {
            let base = k * len;
            let cos_row = &self.cos[base..base + len];
            *out_k = frame
                .iter()
                .zip(&self.window)
                .zip(cos_row)
                .map(|((f, w), c)| f * w * c)
                .sum();
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/mdct.rs"]
mod tests;
