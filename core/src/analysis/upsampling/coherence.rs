//! Compare gain-normalized transition shapes without pooling channel energy
//! or window counts. Only the original, unmasked FFTs can corroborate an edge.

use super::edge::{self, Edge, Power};
use super::{Evidence, WINDOW};

// One doubling of residual power at most, and only with a quieter
// independent channel. The ordinary depth limit stays in force elsewhere.
pub(super) const FLOOR_DEPTH: f64 = edge::NORMAL_DEPTH - 10.0 * std::f64::consts::LOG10_2;

// Reference power of white 24-bit rounding noise. For a full-scale range
// of ±1 the step is 2^-23, variance = step²/12. The unnormalized FFT
// multiplies that variance by the squared taper's energy, N * mean(sin^8).
// This is an absolute ceiling reference, not a claim about the source format.
const ROUNDING_POWER: f64 = (WINDOW as f64 * 35.0 / 128.0) / (12.0 * (1_u64 << 46) as f64);

pub(super) struct Floor {
    low: f64,
    high: f64,
}

impl Floor {
    /// Validate the unnormalized stopband before comparing the channels.
    /// A burst cannot be made harmless by a long stretch of silence.
    pub fn measure(power: &Power, windows: &[Power], band: usize, reference: f64) -> Option<Self> {
        let start = edge::tail_start(band);
        let tail = &power[start..];
        let mean = edge::mean(tail);
        // A step between two flat regions gives no transition shape to
        // compare. Resolve two intermediate levels clear of either plateau.
        // A gradual roll-off can span the window test's wide neighborhoods,
        // so require its full local fall across the central pair as well.
        let left = edge::db(power[band - 1]);
        let right = edge::db(power[band]);
        if reference - left < edge::CROSSING_DB
            || left - right < edge::FRAME_STEP
            || right - edge::db(mean) < edge::CROSSING_DB
            || mean > 2.0 * ROUNDING_POWER
            || windows.iter().any(|p| edge::mean(&p[start..]) > 2.0 * mean)
        {
            return None;
        }
        Some(Self {
            low: tail.iter().copied().fold(f64::INFINITY, f64::min),
            high: edge::peak(tail),
        })
    }
}

pub(super) struct Profile {
    pub shape: Vec<f64>,
    pub strict: bool,
    pub needs_floor: bool,
    pub floor: Option<Floor>,
    pub candidate: (Edge, usize),
    pub active: usize,
}

/// Keep the ordinary verdict whenever it already has sufficient support.
/// A missing profile on any active channel vetoes the alternative entirely.
pub(super) fn resolve(ordinary: Evidence, profiles: &[Option<Profile>]) -> Evidence {
    if profiles.len() < 2 || ordinary.supported() {
        return ordinary;
    }
    let Some(first) = profiles.first().and_then(Option::as_ref) else {
        return ordinary;
    };
    let mut low = first.shape.clone();
    let mut high = low.clone();
    let mut anchored = false;
    let check_floor = profiles.iter().flatten().any(|p| p.needs_floor);
    let mut quietest = f64::INFINITY;
    let mut loudest = 0.0_f64;
    let mut shared = Evidence::default();
    for profile in profiles {
        let Some(p) = profile else {
            return ordinary;
        };
        if p.candidate.0.band != first.candidate.0.band {
            return ordinary;
        }
        // The entire spread must fit inside one half-amplitude crossing
        // (6 dB, see docs/upsampling.md), even with more than two channels.
        for ((lo, hi), &level) in low.iter_mut().zip(&mut high).zip(&p.shape) {
            *lo = lo.min(level);
            *hi = hi.max(level);
            if *hi - *lo > edge::CROSSING_DB {
                return ordinary;
            }
        }
        if check_floor {
            // Never combine a raised reference peak with a raised residual.
            // Compare all tail bands across all channels in absolute units:
            // a common low floor can sit closer to one channel's treble.
            let Some(floor) = p.floor.as_ref().filter(|_| p.strict) else {
                return ordinary;
            };
            quietest = quietest.min(floor.low);
            loudest = loudest.max(floor.high);
            if quietest <= 0.0 || loudest > 2.0 * quietest {
                return ordinary;
            }
        }
        anchored |= p.strict && !p.needs_floor;
        shared.include(Some(p.candidate), p.active);
    }
    if anchored && shared.supported() {
        shared
    } else {
        ordinary
    }
}
