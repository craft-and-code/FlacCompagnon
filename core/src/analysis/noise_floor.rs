//! Estimate the residual level from quiet windows of decoded PCM.

use serde::{Deserialize, Serialize};

// Prefer multiple quiet windows over the minimum of one window. The 20 dB
// separation requires their power to be at most 1% of the typical window.
const MIN_WINDOWS: usize = 20;
const MIN_SEPARATION_DB: f32 = 20.0;

/// A quiet-passage noise estimate and the evidence behind it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct NoiseFloor {
    /// Duration of a complete, non-overlapping window in seconds.
    pub window_secs: f64,
    /// Number of complete windows examined.
    pub complete_windows: u64,
    /// Windows with enough nonzero frames and measurable AC energy.
    pub eligible_windows: usize,
    /// Tenth percentile of eligible RMS levels, in dBFS.
    pub quiet_percentile_dbfs: Option<f32>,
    /// Median eligible RMS level, in dBFS.
    pub median_dbfs: Option<f32>,
    /// Quiet-passage estimate, admitted only with enough coverage and separation.
    pub estimate_dbfs: Option<f32>,
}

#[derive(Clone, Copy, Default)]
struct ChannelWindow {
    first: f64,
    sum: f64,
    squares: f64,
}

impl ChannelWindow {
    fn push(&mut self, sample: f32, start: bool) {
        let sample = f64::from(sample);
        if start {
            self.first = sample;
        }
        // A nearby reference avoids subtracting two large powers to recover
        // a small fluctuation on a channel with a large constant offset.
        let offset = sample - self.first;
        self.sum += offset;
        self.squares += offset * offset;
    }

    fn power(self, frames: f64) -> f64 {
        (self.squares / frames - (self.sum / frames).powi(2)).max(0.0)
    }
}

pub(super) struct NoiseFloorMeter {
    sample_rate: u32,
    window_frames: u32,
    frames: u32,
    nonzero_frames: u32,
    complete_windows: u64,
    channels: Vec<ChannelWindow>,
    powers: Vec<f64>,
}

impl NoiseFloorMeter {
    pub(super) fn new(sample_rate: u32, channels: usize) -> Option<Self> {
        (sample_rate > 0 && (1..=32).contains(&channels)).then(|| Self {
            sample_rate,
            window_frames: sample_rate.div_ceil(2),
            frames: 0,
            nonzero_frames: 0,
            complete_windows: 0,
            channels: vec![ChannelWindow::default(); channels],
            powers: Vec::new(),
        })
    }

    pub(super) fn push_frame(&mut self, samples: &[f32]) {
        let mut nonzero = false;
        for (window, &sample) in self.channels.iter_mut().zip(samples) {
            nonzero |= sample != 0.0;
            window.push(sample, self.frames == 0);
        }
        self.nonzero_frames += u32::from(nonzero);
        self.frames += 1;
        if self.frames == self.window_frames {
            self.finish_window();
        }
    }

    fn finish_window(&mut self) {
        self.complete_windows += 1;
        // Exclude windows dominated by padding or exact-zero gaps. Keep at
        // least 90% nonzero frames, counting a frame if any channel has signal.
        if u64::from(self.nonzero_frames) * 10 >= u64::from(self.window_frames) * 9 {
            let frames = f64::from(self.window_frames);
            let power = self.channels.iter().map(|ch| ch.power(frames)).sum::<f64>()
                / self.channels.len() as f64;
            if power > 0.0 && power.is_finite() {
                self.powers.push(power);
            }
        }
        self.frames = 0;
        self.nonzero_frames = 0;
        self.channels.fill(ChannelWindow::default());
    }

    pub(super) fn finish(mut self) -> NoiseFloor {
        let n = self.powers.len();
        let mut result = NoiseFloor {
            window_secs: f64::from(self.window_frames) / f64::from(self.sample_rate),
            complete_windows: self.complete_windows,
            eligible_windows: n,
            quiet_percentile_dbfs: None,
            median_dbfs: None,
            estimate_dbfs: None,
        };
        if n >= MIN_WINDOWS {
            let mut level_at = |index| {
                let (_, power, _) = self.powers.select_nth_unstable_by(index, f64::total_cmp);
                (10.0 * power.log10()) as f32
            };
            let quiet = level_at(n.div_ceil(10) - 1);
            let median = level_at(n.div_ceil(2) - 1);
            result.quiet_percentile_dbfs = Some(quiet);
            result.median_dbfs = Some(median);
            result.estimate_dbfs = (median - quiet >= MIN_SEPARATION_DB).then_some(quiet);
        }
        result
    }
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/noise_floor.rs"]
mod tests;
