//! Agreement across independent passages, followed by a confidence probe
//! which cannot promote or suppress any finding.
use super::{
    passages::{Passage, Selection, Source},
    profile::{Peak, Profile, Ranking},
    sweep::Sweep,
    *,
};
use crate::transcode::AacConfidence;

// The lot 6–9 comparisons retained one three-bit attenuation. A second
// attenuation is outside the validated search.
const RETRY_GAIN: f64 = 1.0 / 8.0;
// Non-periodic shifts from the lot 9 comparison, in samples per channel.
const SHIFTS: [isize; 3] = [37, 317, -911];

struct Search<'a> {
    sweep: Sweep<'a>,
    offsets: Vec<usize>,
    params: &'a AacParams,
    mp3: bool,
}

impl Search<'_> {
    fn profile(&self, pass: &Passage) -> Option<Ranking> {
        let mut grid = vec![None; LONG_LEN];
        self.sweep.measure(pass, &mut grid, &self.offsets)?;
        Some(Ranking::from(&grid))
    }

    fn second(&self, first: &Ranking, pass: &Passage, phase: bool) -> Option<(Vec<Peak>, bool)> {
        let sig = self.params.significance;
        let need = first.priority(sig, phase);
        let (initial, mut other): (Vec<_>, Vec<_>) =
            self.offsets.iter().copied().partition(|&i| need[i]);
        let mut grid: Profile = vec![None; LONG_LEN];
        self.sweep.measure(pass, &mut grid, &initial)?;
        let mut eligible = first.peaks[0].score > sig;
        let mut rank = Ranking::from(&grid);
        let mut matches = first.matches(&rank, sig, phase, self.mp3);
        // Prefer nearby competitors. Batch size affects cost only.
        other.sort_unstable_by_key(|i| {
            first
                .peaks
                .map(|p| {
                    let d = p.offset().abs_diff(*i);
                    d.min(LONG_LEN - d)
                })
                .into_iter()
                .min()
        });
        for batch in other.chunks(128) {
            eligible |= rank.peaks[0].score > sig;
            if matches.is_empty() && (!phase || self.mp3 || eligible) {
                break;
            }
            self.sweep.measure(pass, &mut grid, batch)?;
            rank = Ranking::from(&grid);
            matches = first.matches(&rank, sig, phase, self.mp3);
        }
        Some((matches, eligible || rank.peaks[0].score > sig))
    }

    fn follow(&self, sel: &mut Selection<'_>) -> Option<Vec<Peak>> {
        let (Some(a), Some(b)) = (sel.next(), sel.next()) else {
            return Some(vec![]);
        };
        let first = self.profile(&a)?;
        if first.peaks[0].score <= self.params.significance {
            return Some(vec![]);
        }
        Some(self.second(&first, &b, false)?.0)
    }

    fn confidence(&self, source: &Source<'_>, gain: f64, peaks: &[Peak]) -> Option<AacConfidence> {
        let mut live: Vec<usize> = peaks.iter().map(|p| p.offset()).collect();
        live.sort_unstable();
        live.dedup();
        // The extra groups use the undisplaced grid. Check availability
        // before reporting a failed probe on short tracks.
        let mut hold = Selection::new(source, self.params.frames, 0, gain)?;
        hold.skip(4)?;
        let fifth = hold.next()?;
        let sixth = hold.next()?;
        for delta in SHIFTS.into_iter().chain([0]) {
            if (self.sweep.cancelled)() {
                return None;
            }
            let shifted;
            let groups = if delta == 0 {
                [&fifth, &sixth]
            } else {
                let mut sel = Selection::new(source, self.params.frames, delta, gain)?;
                shifted = [sel.next()?, sel.next()?];
                [&shifted[0], &shifted[1]]
            };
            for group in groups {
                let keys = live
                    .iter()
                    .map(|&p| displaced(p, delta))
                    .collect::<Vec<_>>();
                let mut grid = vec![None; LONG_LEN];
                self.sweep.measure(group, &mut grid, &keys)?;
                if !retain_supported(&mut live, &grid, delta, self.params.significance) {
                    return Some(AacConfidence::Uncertain);
                }
            }
        }
        Some(AacConfidence::Stable)
    }
}

fn displaced(centre: usize, delta: isize) -> usize {
    (centre as isize + delta).rem_euclid(LONG_LEN as isize) as usize
}

// Intersect the survivors. Different strong centres cannot take turns
// passing different groups or shifts.
fn retain_supported(live: &mut Vec<usize>, grid: &Profile, delta: isize, sig: f64) -> bool {
    live.retain(|&p| grid[displaced(p, delta)].is_some_and(|v| v[0].score > sig));
    !live.is_empty()
}

pub(crate) fn search(
    ch: &[Vec<f64>],
    rate: u32,
    params: &AacParams,
    mp3: bool,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<(TranscodeEvidence, Option<AacConfidence>)> {
    if cancelled() || params.scalefactors == 0 {
        return None;
    }
    let bands = BandSet::new(supported_rate_khz(rate)?, params)?;
    let source = Source::new(ch)?;
    let search = Search {
        sweep: Sweep {
            bands: &bands,
            cancelled,
        },
        offsets: (0..params.alignments.clamp(1, LONG_LEN)).collect(),
        params,
        mp3,
    };
    let mut sel = Selection::new(&source, params.frames, 0, 1.)?;
    let first = search.profile(&sel.next()?)?;
    let peak = first.peaks[0];
    let full = ch.len() > 1 && search.offsets.len() == LONG_LEN;
    let Some(two) = full.then(|| sel.next()).flatten() else {
        let hit = peak.score > params.significance;
        return Some((peak.verdict(hit), hit.then_some(AacConfidence::Unverified)));
    };
    let (mut accepted, eligible) = search.second(&first, &two, true)?;
    let mut gain = 1.;
    if !mp3 && accepted.is_empty() && eligible {
        accepted = search.follow(&mut sel)?;
    }
    if !mp3 && accepted.is_empty() {
        gain = RETRY_GAIN;
        let mut attenuated = Selection::new(&source, params.frames, 0, gain)?;
        accepted = search.follow(&mut attenuated)?;
    }
    let Some(&best) = accepted.first() else {
        return Some((peak.verdict(false), None));
    };
    let confidence = search
        .confidence(&source, gain, &accepted)
        .unwrap_or(AacConfidence::Unverified);
    (!cancelled()).then_some((best.verdict(true), Some(confidence)))
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/aac_confidence.rs"]
mod tests;
