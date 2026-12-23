//! Signed extrema and RMS within display buckets, including at sample-level zoom.
use super::{invalid, Source};
use crate::AnalysisError;
use serde::Serialize;

/// Minima, maxima and root mean square on a common time grid.
#[derive(Clone, Serialize)]
pub struct Envelope {
    min: Vec<f32>,
    max: Vec<f32>,
    rms: Vec<f32>,
    mean_square: f64,
    #[serde(skip)]
    sums: Vec<(f64, u64)>,
    #[serde(skip)]
    frames: u64,
}

impl Envelope {
    pub(super) fn new(frames: u64) -> Self {
        let width = frames.min(2048) as usize;
        Self {
            min: vec![f32::INFINITY; width],
            max: vec![f32::NEG_INFINITY; width],
            rms: vec![0.0; width],
            mean_square: 0.0,
            sums: vec![(0.0, 0); width],
            frames,
        }
    }

    /// Lowest and highest sample of each bucket, left to right.
    pub fn extrema(&self) -> impl Iterator<Item = (f32, f32)> + '_ {
        self.min.iter().copied().zip(self.max.iter().copied())
    }

    pub(super) fn push(&mut self, frame: u64, samples: &[f32]) {
        let index = (u128::from(frame) * self.min.len() as u128 / u128::from(self.frames)) as usize;
        if let (Some(lo), Some(hi), Some((sum, count))) = (
            self.min.get_mut(index),
            self.max.get_mut(index),
            self.sums.get_mut(index),
        ) {
            for &value in samples {
                *lo = lo.min(value);
                *hi = hi.max(value);
                *sum += f64::from(value).powi(2);
                *count += 1;
            }
        }
    }

    pub(super) fn finish(&mut self) {
        // Display buckets can differ by one frame. Their unweighted average
        // would give an impulse a different level depending on its position.
        let mut energy = 0.0;
        let mut samples = 0;
        for (rms, (sum, count)) in self.rms.iter_mut().zip(self.sums.drain(..)) {
            energy += sum;
            samples += count;
            *rms = (sum / count.max(1) as f64).sqrt() as f32;
        }
        self.mean_square = energy / samples.max(1) as f64;
    }
}

impl Source {
    /// Produce one mixed, one selected, or two independent waveform lanes.
    pub fn waveform(
        &self,
        start: f64,
        end: f64,
        channel: Option<usize>,
        split: bool,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Vec<Envelope>, AnalysisError> {
        let range = self.range(start, end)?;
        let separate = split && channel.is_none() && self.info.channels == 2;
        let mut lanes: Vec<_> = (0..if separate { 2 } else { 1 })
            .map(|_| Envelope::new(range.1 - range.0))
            .collect();
        let mut index = 0;
        self.visit(range, cancelled, |samples| {
            for frame in samples.chunks_exact(self.info.channels) {
                for (i, lane) in lanes.iter_mut().enumerate() {
                    let values = if let Some(ch) = channel.or(separate.then_some(i)) {
                        std::slice::from_ref(frame.get(ch).ok_or_else(invalid)?)
                    } else {
                        frame
                    };
                    lane.push(index, values);
                }
                index += 1;
            }
            Ok(())
        })?;
        for lane in &mut lanes {
            lane.finish()
        }
        Ok(lanes)
    }
}
