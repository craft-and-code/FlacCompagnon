//! Unweighted sample levels and loud-passage DR from the same block energies.

use super::compensated_sum::CompensatedSum;

// Preserve the DR estimator's block duration (~3 s at 44.1 kHz) and loudest 20%.
pub(super) const BLOCK_FRAMES: u64 = 131_072;
const TOP_FRACTION: f64 = 0.2;

#[derive(Default)]
pub(super) struct DynamicsMeter {
    block_energy: f64,
    block_frames: u64,
    blocks: Vec<f64>,
    complete_energy: CompensatedSum,
}

#[derive(Default)]
pub(super) struct Dynamics {
    pub dr_db: Option<f32>,
    pub rms_dbfs: Option<f32>,
    pub crest_factor_db: Option<f32>,
}

impl DynamicsMeter {
    pub(super) fn push_frame(&mut self, samples: &[f32]) {
        let energy: f64 = samples.iter().map(|&s| f64::from(s).powi(2)).sum();
        self.block_energy += energy / samples.len() as f64;
        self.block_frames += 1;
        if self.block_frames == BLOCK_FRAMES {
            self.complete_energy.push(self.block_energy);
            self.blocks.push(self.block_energy / BLOCK_FRAMES as f64);
            self.block_energy = 0.0;
            self.block_frames = 0;
        }
    }

    pub(super) fn finish(mut self, peak: f32, frames: u64) -> Dynamics {
        if frames == 0 || peak <= 0.0 || !peak.is_finite() {
            return Dynamics::default();
        }
        let peak = f64::from(peak);
        // Count every frame, including silence and tails too short for DR.
        self.complete_energy.push(self.block_energy);
        let power = self.complete_energy.total() / frames as f64;
        if !power.is_finite() || power <= 0.0 {
            return Dynamics::default();
        }
        let crest = |rms: f64| (20.0 * (peak / rms).log10()).max(0.0) as f32;
        if self.block_frames >= BLOCK_FRAMES / 4 {
            self.blocks
                .push(self.block_energy / self.block_frames as f64);
        }
        self.blocks.sort_unstable_by(|a, b| b.total_cmp(a));
        let top = (self.blocks.len() as f64 * TOP_FRACTION).ceil() as usize;
        let loud_rms =
            (top > 0).then(|| (self.blocks.iter().take(top).sum::<f64>() / top as f64).sqrt());
        Dynamics {
            dr_db: loud_rms.filter(|&rms| rms > 1e-9).map(crest),
            rms_dbfs: Some((10.0 * power.log10()) as f32),
            crest_factor_db: Some(crest(power.sqrt())),
        }
    }
}
