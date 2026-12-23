//! Sweeping every sample alignment, and judging the best one against the rest.
//!
//! Both codec detectors ask the same question at each alignment ("how many
//! rounding trials landed on the codec's grid?") and need the same answer from
//! the whole sweep: does **one** alignment stand out?
//!
//! # Why the score alone is not enough
//!
//! The paper compares the best score with a fixed threshold, which assumes that
//! lossless audio scores the same low value everywhere. Tonal, dark or very
//! quiet audio does not: a scalefactor band holding one partial and a noise
//! floor rounds almost perfectly at *any* alignment, so its score rises at all
//! 1024 of them together. Measured on lossless material, the best AAC score was
//! 0.009 for noise, 0.009 to 0.017 for a set of synthesizer pads and 0.26 for a
//! 24-bit sine, against the reference threshold of 0.0125. Pads that differed
//! only in key therefore received different verdicts.
//!
//! A codec's grid has a property tonal audio cannot imitate: it exists at the
//! encoder's own frame boundary and disappears one or two samples away. So each
//! file supplies its own null model. The other alignments show what this audio
//! scores by chance, and the best one must rise clear of them.

use super::criterion::TARGET_PROBABILITY;
use super::TranscodeEvidence;

/// Contrast from which one alignment counts as a codec's frame boundary.
///
/// Measured with the default searches. Lossless: 108 one-minute excerpts of
/// synthesizer pads reached 5.8 and 40 synthetic signals (tones, chords, saws,
/// noise, pulses) 6.6. Lossy versions of the same pads: 69 of 72 reached 8, most
/// of them 20 to 260. The table is in `docs/transcoding.md`.
pub const MIN_CONTRAST: f64 = 8.0;

/// Alignments this close to the best one are left out of the background: low
/// bands vary slowly enough to stay near the grid a sample or two away.
const PEAK_REACH: usize = 2;

/// Fewest background alignments that can describe chance. Production sweeps
/// supply over 500; a shorter one still scores but never claims a peak.
const MIN_BACKGROUND: usize = 64;

/// Trials that landed on the grid at one alignment, out of those attempted.
#[derive(Debug, Clone, Copy, Default)]
pub struct Tally {
    /// Trials whose rounding error fell below the band's threshold.
    pub hits: usize,
    /// All trials, including those rejected as uninformative.
    pub trials: usize,
}

impl Tally {
    /// Add another frame's `(hits, trials)`.
    pub fn add(&mut self, (hits, trials): (usize, usize)) {
        self.hits += hits;
        self.trials += trials;
    }

    fn ratio(self) -> f64 {
        if self.trials == 0 {
            0.0
        } else {
            self.hits as f64 / self.trials as f64
        }
    }
}

/// Measure every alignment and return the best, with its contrast.
///
/// Alignments are split across threads because they are independent: each one
/// re-measures the same frames from a different starting sample. The work is
/// uniform, so a fixed split over `std::thread` is as good as a pool and keeps
/// the crate free of a parallelism dependency. `new_worker` builds one thread's
/// scratch buffers.
///
/// Returns `None` when `cancelled` fires or `measure` runs out of samples.
pub fn sweep<W>(
    alignments: usize,
    min_contrast: f64,
    cancelled: &(dyn Fn() -> bool + Sync),
    new_worker: impl Fn() -> W + Sync,
    measure: impl Fn(&mut W, usize) -> Option<Tally> + Sync,
) -> Option<TranscodeEvidence> {
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .clamp(1, alignments.max(1));
    let per = alignments.div_ceil(threads);
    let (new_worker, measure) = (&new_worker, &measure);

    let parts: Vec<Option<Vec<Tally>>> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..threads)
            .map(|t| {
                let range = t * per..((t + 1) * per).min(alignments);
                scope.spawn(move || {
                    let mut worker = new_worker();
                    range
                        .map(|offset| {
                            if cancelled() {
                                return None;
                            }
                            measure(&mut worker, offset)
                        })
                        .collect()
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|h| match h.join() {
                Ok(v) => v,
                // A worker panicked. Turning that into `None` would read as
                // "no answer" and, in the UI, as clean. Every index in a sweep
                // derives from constants, never from the file, so this is a
                // programming fault: re-raise it.
                Err(payload) => std::panic::resume_unwind(payload),
            })
            .collect()
    });

    let mut tallies = Vec::with_capacity(alignments);
    for part in parts {
        tallies.extend(part?);
    }
    Some(judge(&tallies, min_contrast))
}

/// Find the best alignment and how far it stands out from the others.
fn judge(tallies: &[Tally], min_contrast: f64) -> TranscodeEvidence {
    let (mut offset, mut likelihood, mut trials) = (0, 0.0, 0);
    for (at, tally) in tallies.iter().enumerate() {
        if tally.ratio() > likelihood {
            (offset, likelihood, trials) = (at, tally.ratio(), tally.trials);
        }
    }
    let contrast = contrast(tallies, offset, likelihood, trials);
    TranscodeEvidence {
        likelihood,
        offset,
        contrast,
        detected: contrast >= min_contrast,
    }
}

/// Height of the best score above the median of the other alignments, in units
/// of their spread. Zero when there is nothing to compare.
fn contrast(tallies: &[Tally], offset: usize, likelihood: f64, trials: usize) -> f64 {
    // The offsets are cyclic: a full sweep spans exactly one frame, so its last
    // alignment sits next to its first.
    let mut others: Vec<f64> = tallies
        .iter()
        .enumerate()
        .filter(|(at, _)| {
            let apart = at.abs_diff(offset);
            apart.min(tallies.len() - apart) > PEAK_REACH
        })
        .map(|(_, tally)| tally.ratio())
        .collect();
    if others.len() < MIN_BACKGROUND || trials == 0 {
        return 0.0;
    }
    others.sort_by(f64::total_cmp);
    let median = others[others.len() / 2];
    let count = others.len() as f64;
    let mean = others.iter().sum::<f64>() / count;
    // The standard deviation, not a robust spread, on purpose. A periodic
    // signal repeats its best score at several alignments, and those repeats
    // have to count against it.
    let spread = (others.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / count).sqrt();
    // A nearly empty signal can score zero almost everywhere, and any lone hit
    // would then look infinitely significant. Chance alone spreads the ratio of
    // `trials` attempts at probability P by at least this much.
    let chance = (TARGET_PROBABILITY * (1.0 - TARGET_PROBABILITY) / trials as f64).sqrt();
    (likelihood - median) / spread.max(chance)
}

#[cfg(test)]
#[path = "../../tests/unit/transcode/alignment.rs"]
mod tests;
