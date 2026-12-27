//! A single-channel candidate has no independent stereo agreement. Its
//! winning alignment should stand out in the scores of the same sweep.
use super::TARGET_PROBABILITY;

// Validated against tonal PCM and actual mono encodes. See docs/transcoding.md.
const MIN_CONTRAST: f64 = 8.0;
const EXCLUDED_NEIGHBOURS: usize = 2;
const MIN_BACKGROUND: usize = 64;

#[derive(Clone, Copy)]
pub(super) struct Score {
    pub fraction: f64,
    pub trials: usize,
}

pub(super) fn is_weak(grid: &[Score], centre: usize) -> bool {
    measure(grid, centre).is_some_and(|contrast| contrast < MIN_CONTRAST)
}

fn measure(grid: &[Score], centre: usize) -> Option<f64> {
    let score = grid.get(centre)?;
    if score.trials == 0 {
        return None;
    }
    let mut background: Vec<f64> = grid
        .iter()
        .enumerate()
        .filter_map(|(i, point)| {
            let d = centre.abs_diff(i);
            (d.min(grid.len() - d) > EXCLUDED_NEIGHBOURS).then_some(point.fraction)
        })
        .collect();
    if background.len() < MIN_BACKGROUND {
        return None;
    }
    background.sort_unstable_by(f64::total_cmp);
    let median = *background.get(background.len() / 2)?;
    let count = background.len() as f64;
    let mean = background.iter().sum::<f64>() / count;
    let spread = (background.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / count).sqrt();
    // A nearly uniform background should not amplify differences smaller
    // than the nominal binomial sampling noise of this fraction.
    let p = TARGET_PROBABILITY;
    let floor = (p * (1.0 - p) / score.trials as f64).sqrt();
    Some((score.fraction - median) / spread.max(floor))
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/mp3_contrast.rs"]
mod tests;
