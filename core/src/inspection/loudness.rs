//! Bounded loudness samples on the same source clock as the inspection plots.
use super::{invalid, Source};
use crate::{analysis::loudness::LoudnessMeter, AnalysisError};
use serde::Serialize;

const MAX_STEPS: u64 = 2400;

/// Ungated LUFS at the end of each complete trailing window.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoudnessPoint {
    /// Seconds from the first source sample to the window end.
    pub time: f64,
    /// Level of the preceding 400 ms.
    pub momentary: Option<f32>,
    /// Level of the preceding 3 seconds.
    pub short_term: Option<f32>,
}

impl Source {
    /// Sample full-track loudness once so zooming never resets the filter history.
    /// Returns no curve when the source has no usable loudness windows.
    pub fn loudness(
        &self,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Vec<LoudnessPoint>, AnalysisError> {
        let info = self.info;
        let Some(mut meter) = LoudnessMeter::for_trace(info.sample_rate, info.channels) else {
            return Ok(Vec::new());
        };
        let rate = f64::from(info.sample_rate);
        let range = self.range(0.0, info.frames as f64 / rate)?;
        let windows = meter.window_lengths();
        let hop = u64::from(info.sample_rate / 10).max(info.frames.div_ceil(MAX_STEPS));
        let mut points = Vec::new();
        let mut frame = 0u64;
        self.visit(range, cancelled, |samples| {
            for samples in samples.chunks_exact(info.channels) {
                meter.push_frame(samples);
                frame += 1;
                if frame >= windows[0]
                    && (frame.is_multiple_of(hop)
                        || windows.contains(&frame)
                        || frame == info.frames)
                {
                    let [momentary, short_term] = meter.window_levels();
                    points.push(LoudnessPoint {
                        time: frame as f64 / rate,
                        momentary,
                        short_term,
                    });
                }
            }
            Ok(())
        })?;
        if frame != info.frames {
            return Err(invalid());
        }
        if !points
            .iter()
            .any(|point| point.momentary.is_some() || point.short_term.is_some())
        {
            points.clear();
        }
        Ok(points)
    }
}

#[cfg(test)]
#[path = "../../tests/unit/inspection/loudness.rs"]
mod tests;
