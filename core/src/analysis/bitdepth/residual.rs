//! Conservative exception for shaped export noise on the 16-in-24 grid.
//! All bounds come from the SoX exports and mixed-precision controls in
//! docs/upscaling.md. A failed noise check never changes the original narrow
//! test when every sample remains within one sixteenth of the grid spacing.

use super::WINDOW_SAMPLES;
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::sync::{Arc, OnceLock};

#[derive(Default)]
pub(super) struct Residual {
    history: [i32; 3],
    skip_means: u8,
    clipped: u64,
    outside: u64,
    block: u32,
    run: u32,
    exceeds_sparse: bool,
    veto: bool,
    positive: u64,
    negative: u64,
    energy: i64,
    adjacent: i64,
    spectrum: Spectrum,
}

impl Residual {
    pub(super) fn new() -> Self {
        // A file can start mid-stream. Only use complete four-sample means.
        Self {
            skip_means: 3,
            ..Self::default()
        }
    }

    pub(super) fn push(&mut self, sample: i32, r: i32, pos: u32) -> bool {
        if self.veto {
            return r.abs() <= 16;
        }
        if pos == 0 {
            self.block = 0;
        }
        if r.abs() > 16 {
            self.outside += 1;
            self.block += 1;
            self.run += 1;
            if r.abs() > 48 || self.block > WINDOW_SAMPLES / 8 || self.run > 64 {
                return false;
            }
            self.exceeds_sparse |= r.abs() > 32 || self.block > 12 || self.run > 8;
        } else {
            self.run = 0;
            self.positive += u64::from(r > 0);
            self.negative += u64::from(r < 0);
        }
        let [a, b, c] = self.history;
        self.history = [r, a, b];
        self.energy += i64::from(r * r);
        self.adjacent += i64::from(r * a);

        // The binomial mean cancels alternating noise. Four residuals of the
        // same nonzero sign reach at least one LSB, even in a very quiet tail.
        // Clipping at an integer rail hides the residual in four adjacent means.
        if sample == -8_388_608 || sample == 8_388_607 {
            self.clipped += 1;
            self.skip_means = 4;
        }
        if self.skip_means != 0 {
            self.skip_means -= 1;
        } else if (r + 3 * (a + b) + c).abs() >= 8 {
            self.veto = true;
        }
        if !self.veto {
            self.veto = self.spectrum.tonal(r);
        }
        !self.veto || self.outside == 0
    }

    pub(super) fn allows(&self, declared: u32, windows: u32) -> bool {
        if self.outside == 0 {
            return true;
        }
        let support = u64::from(windows) * u64::from(WINDOW_SAMPLES);
        // An excursion guarantees positive energy. Very strong alternation can
        // also indicate a periodic signal rather than shaped noise.
        let corr = self.adjacent as f64 / self.energy as f64;
        let sparse = !self.exceeds_sparse && self.outside <= support / 10_000;
        let dense = self.outside <= support / 16 && self.outside >= support / 1000;
        declared == 24
            && windows >= 16
            && self.clipped <= support / 1000
            && self.positive.min(self.negative) >= support / 20
            && (-0.97..=-0.80).contains(&corr)
            && (sparse || dense)
    }
}

// A high, sustained tone can disappear in the binomial mean. Concentration
// within a local band reveals it even on the rising slope of shaped noise.
#[derive(Default)]
struct Spectrum {
    bins: Vec<Complex<f32>>,
    scratch: Vec<Complex<f32>>,
}

impl Spectrum {
    fn tonal(&mut self, r: i32) -> bool {
        const N: usize = WINDOW_SAMPLES as usize;
        static FFT: OnceLock<Arc<dyn Fft<f32>>> = OnceLock::new();
        // Avoid allocating an FFT buffer for exact padding or ordinary TPDF.
        if self.bins.is_empty() && r.abs() <= 4 {
            return false;
        }
        self.bins.push(Complex::new(r as f32, 0.0));
        if self.bins.len() != N {
            return false;
        }
        let fft = FFT.get_or_init(|| FftPlanner::new().plan_fft_forward(N));
        self.scratch
            .resize(fft.get_inplace_scratch_len(), Complex::default());
        fft.process_with_scratch(&mut self.bins, &mut self.scratch);
        // Include Nyquist in the last band so a tone at half the sample
        // rate cannot hide behind an otherwise convincing residual.
        let mut bands = self
            .bins
            .as_chunks::<32>()
            .0
            .iter()
            .take(N / 64)
            .enumerate();
        let tonal = bands.any(|(index, band)| {
            let mut peak = if index + 1 == N / 64 {
                self.bins.get(N / 2).map_or(0.0, Complex::norm_sqr)
            } else {
                0.0
            };
            let mut energy = peak;
            for x in band {
                let p = x.norm_sqr();
                peak = peak.max(p);
                energy += p;
            }
            peak > 0.60 * energy
        });
        self.bins.clear();
        tonal
    }
}
