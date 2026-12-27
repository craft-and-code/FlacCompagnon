//! Independent passage groups distinguish persistent MP3 alignment from
//! a strong isolated Side peak, which also occurs on some AAC sources.
use super::*;

pub(crate) struct Search {
    pub(crate) primary: TranscodeEvidence,
    late: Option<TranscodeEvidence>,
    channels: Option<TranscodeEvidence>,
    weak_contrast: bool,
}

impl Search {
    /// An existing AAC finding makes either rescue alone ambiguous. Add MP3
    /// only when both kinds of evidence point to the very same position.
    pub(crate) fn resolve(self, aac: bool) -> TranscodeEvidence {
        if self.primary.detected {
            // AAC has already used the original MP3 candidate to resolve
            // its own search paths. Contrast affects only the MP3 verdict.
            return TranscodeEvidence {
                detected: !self.weak_contrast,
                ..self.primary
            };
        }
        match (self.late, self.channels) {
            (Some(l), Some(c)) if l.offset == c.offset || !aac => stronger(l, c),
            (one, other) if !aac => one.or(other).unwrap_or(self.primary),
            _ => self.primary,
        }
    }
}

fn stronger(a: TranscodeEvidence, b: TranscodeEvidence) -> TranscodeEvidence {
    if b.likelihood > a.likelihood {
        b
    } else {
        a
    }
}

struct Group {
    best: TranscodeEvidence,
    // Side can dominate even if the other three all share an MP3 position.
    common: Option<TranscodeEvidence>,
}

impl Group {
    fn new([l, r, m, s]: [TranscodeEvidence; 4]) -> Self {
        let common = [l, r, m]
            .iter()
            .all(|e| e.detected && e.offset == l.offset)
            .then(|| stronger(stronger(l, r), m));
        Self {
            best: stronger(stronger(l, r), stronger(m, s)),
            common,
        }
    }
}

fn repeated(first: TranscodeEvidence, next: TranscodeEvidence) -> Option<TranscodeEvidence> {
    (first.offset == next.offset && (first.detected || next.detected))
        .then(|| stronger(first, next))
}

fn resolve_groups(groups: &[Group]) -> Option<Search> {
    let (a, rest) = groups.split_first()?;
    // A short file cannot supply an independent repeat. Keep its original
    // single sweep rather than counting the same frames twice.
    let mut primary = a.best;
    if !rest.is_empty() {
        primary.detected = false;
        if let Some(hit) = rest.iter().find_map(|g| repeated(a.best, g.best)) {
            primary = hit;
        }
    }
    let late = rest.iter().enumerate().find_map(|(i, g)| {
        if !g.best.detected {
            return None;
        }
        rest.iter()
            .skip(i + 1)
            .filter(|h| h.best.detected)
            .find_map(|h| repeated(g.best, h.best))
    });
    let channels = if groups.len() == GROUPS {
        a.common.and_then(|start| {
            rest.iter()
                .try_fold(start, |prev, g| repeated(prev, g.common?))
        })
    } else {
        None
    };
    Some(Search {
        primary,
        late,
        channels,
        weak_contrast: false,
    })
}

// Four disjoint groups supply three later peaks and twelve L/R/M votes.
// This is the configuration tested on the nine transcoding batches.
const GROUPS: usize = 4;

pub(crate) fn search(
    channels: &[Vec<f64>],
    rate: u32,
    bits: Option<u32>,
    params: &Mp3Params,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<Search> {
    let bands = BandSet::new(supported_rate_khz(rate)?, params)?;
    let first = channels.first()?;
    let Some(right) = channels.get(1) else {
        let frames = mp3_groups(first, channels, params, bits)?()?;
        let result = sweep::<true>(first, &frames, &bands, params, cancelled)?;
        return Some(Search {
            primary: result.evidence,
            late: None,
            channels: None,
            weak_contrast: result.weak_contrast,
        });
    };
    let (mid, side) = mid_side(first, right, 0.5);
    let mut pick = mp3_groups(&mid, channels, params, bits)?;
    let mut groups = Vec::<Group>::with_capacity(GROUPS);
    for _ in 0..GROUPS {
        if cancelled() {
            return None;
        }
        let Some(frames) = pick() else { break };
        let run =
            |x: &[f64]| sweep::<false>(x, &frames, &bands, params, cancelled).map(|s| s.evidence);
        let group = Group::new([run(first)?, run(right)?, run(&mid)?, run(&side)?]);
        let done = groups
            .first()
            .is_some_and(|g| repeated(g.best, group.best).is_some());
        groups.push(group);
        if done || params.alignment_count() != GRANULE_LEN {
            break;
        }
    }
    resolve_groups(&groups)
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/mp3_agreement.rs"]
mod tests;
