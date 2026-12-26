//! Two ways to locate an AAC grid. All-zero cells may influence the
//! location, but only the protected fraction at that location can vote.
use super::{TranscodeEvidence, LONG_LEN, SHORT_LEN};

// Four candidates and a circular ±4 stencil retained the shifted peaks
// in the transcoding study (lots 4–9). Neither changes the score threshold.
const LIMIT: usize = 4;
const RADIUS: usize = 4;

#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Peak {
    pub key: usize,
    pub rank: f64,
    pub score: f64,
}

impl Peak {
    pub(super) fn offset(self) -> usize {
        self.key % LONG_LEN
    }
    pub(super) fn better(self, other: Self) -> Self {
        if self.rank > other.rank || (self.rank == other.rank && self.key < other.key) {
            self
        } else {
            other
        }
    }
    pub(super) fn verdict(self, detected: bool) -> TranscodeEvidence {
        TranscodeEvidence {
            likelihood: self.score,
            offset: self.offset(),
            detected,
        }
    }
}

pub(super) type Cell = [Peak; 2];
pub(super) type Profile = Vec<Option<Cell>>;

fn around(centre: usize) -> impl Iterator<Item = usize> {
    (0..=2 * RADIUS).map(move |d| (centre + LONG_LEN - RADIUS + d) % LONG_LEN)
}

fn top(mut v: Vec<Peak>) -> Vec<Peak> {
    v.sort_unstable_by(|a, b| b.rank.total_cmp(&a.rank).then(a.key.cmp(&b.key)));
    v.truncate(LIMIT);
    v
}

pub(super) struct Ranking {
    pub peaks: Cell,
    raw: Vec<Peak>,
    nearby: Vec<Peak>,
}

impl Ranking {
    pub(super) fn from(grid: &Profile) -> Self {
        let mut peaks = [Peak::default(); 2];
        let mut raw = Vec::new();
        let mut nearby = Vec::new();
        for cell in grid.iter().flatten() {
            for j in 0..2 {
                peaks[j] = peaks[j].better(cell[j]);
            }
            let p = cell[0];
            raw.push(p);
            // A partial neighbourhood must never displace a complete one.
            let sum: Option<f64> = around(p.offset())
                .map(|i| Some(grid.get(i)?.as_ref()?[0].score))
                .sum();
            if let Some(rank) = sum {
                nearby.push(Peak {
                    rank,
                    key: p.offset(),
                    score: p.score,
                });
            }
        }
        Self {
            peaks,
            raw: top(raw),
            nearby: top(nearby),
        }
    }

    /// Measuring all possible first-group witnesses up front lets us stop
    /// as soon as the second group's competitors have displaced them all.
    pub(super) fn priority(&self, sig: f64, phase: bool) -> [bool; LONG_LEN] {
        let mut mask = [false; LONG_LEN];
        if phase {
            for p in self.peaks {
                for j in (p.offset() % SHORT_LEN..LONG_LEN).step_by(SHORT_LEN) {
                    mask[j] = true;
                }
            }
        }
        for p in &self.raw {
            if p.score > sig {
                mask[p.offset()] = true;
            }
        }
        for p in &self.nearby {
            if p.score > sig {
                for j in around(p.offset()) {
                    mask[j] = true;
                }
            }
        }
        mask
    }

    /// A secondary pass after an initial miss requires two protected
    /// scores at one exact position. A primary MP3 hit only permits the
    /// stricter phase test for a concurrent AAC signature.
    pub(super) fn matches(&self, b: &Self, sig: f64, phase: bool, mp3: bool) -> Vec<Peak> {
        let mut accepted = Vec::new();
        if phase {
            for (p, q) in self.peaks.into_iter().zip(b.peaks) {
                if p.offset() % SHORT_LEN == q.offset() % SHORT_LEN {
                    accepted.extend([p, q].into_iter().filter(|x| x.score > sig));
                }
            }
        }
        if !mp3 {
            for (left, right) in [(&self.raw, &b.raw), (&self.nearby, &b.nearby)] {
                for p in left.iter().filter(|p| p.score > sig) {
                    if let Some(q) = right
                        .iter()
                        .find(|q| q.score > sig && p.offset() == q.offset())
                    {
                        accepted.push(if q.score > p.score { *q } else { *p });
                    }
                }
            }
        }
        accepted.sort_by(|x, y| y.score.total_cmp(&x.score).then(x.key.cmp(&y.key)));
        accepted
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/aac_profile.rs"]
mod tests;
