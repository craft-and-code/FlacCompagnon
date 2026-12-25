//! Stereo relationship: dual-mono, opposing polarity and channel balance.
//!
//! A file can claim to be stereo while both channels carry an identical signal.
//! Two independent conditions flag it:
//! 1. Every frame had L == R (exact decoded dual mono), or
//! 2. The L-R difference energy is >= 60 dB below the total channel energy.

use serde::{Deserialize, Serialize};

/// Full-stream, unweighted RMS balance. Silent channels are explicit states
/// because an infinite dB difference cannot be represented in JSON.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state")]
pub enum StereoBalance {
    /// Both channels contain signal; zero means equal RMS, not identical audio.
    Measured {
        /// Right minus left RMS level in dB: positive means right is louder.
        right_minus_left_db: f32,
    },
    /// Every left-channel sample is zero, with signal on the right.
    LeftSilent,
    /// Every right-channel sample is zero, with signal on the left.
    RightSilent,
}

/// Full-band Side/Mid power ratio. Zero denominators are explicit JSON states.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state")]
pub enum StereoSideMid {
    /// Both Mid and Side have measurable energy.
    Measured {
        /// Ten times the base-10 logarithm of the Side/Mid energy ratio.
        side_to_mid_db: f32,
    },
    /// The channels are identical, so the ratio is negative infinity.
    MidOnly,
    /// The channels cancel exactly in mono, so the ratio is positive infinity.
    SideOnly,
}

/// Sum of squared normalized PCM samples in each Mid/Side channel.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct StereoMidSideEnergy {
    /// Energy of `(L + R) / 2` across the track.
    pub mid: f64,
    /// Energy of `(L - R) / 2` across the track.
    pub side: f64,
}

impl StereoMidSideEnergy {
    pub(super) fn from_sum_and_difference(sum: f64, difference: f64) -> Option<Self> {
        (sum.is_finite() && difference.is_finite() && sum >= 0.0 && difference >= 0.0).then_some(
            Self {
                mid: sum * 0.25,
                side: difference * 0.25,
            },
        )
    }

    pub(super) fn ratio(self) -> Option<StereoSideMid> {
        match (self.mid > 0.0, self.side > 0.0) {
            (false, false) => None,
            (true, false) => Some(StereoSideMid::MidOnly),
            (false, true) => Some(StereoSideMid::SideOnly),
            (true, true) => Some(StereoSideMid::Measured {
                side_to_mid_db: (10.0 * (self.side.log10() - self.mid.log10())) as f32,
            }),
        }
    }
}

/// Compare channel energy over the same frames. Since RMS = sqrt(E / N),
/// the level difference is 20 log10(RMS_R / RMS_L) = 10 log10(E_R / E_L).
/// Separate logarithms avoid overflow for very unequal energies. This is a
/// descriptive measurement: artistic panning can legitimately be asymmetric.
/// Both channels silent, or invalid energies, yield no measurement.
pub fn analyze_balance(l_energy: f64, r_energy: f64) -> Option<StereoBalance> {
    if !l_energy.is_finite() || !r_energy.is_finite() || l_energy < 0.0 || r_energy < 0.0 {
        return None;
    }
    match (l_energy > 0.0, r_energy > 0.0) {
        (false, false) => None,
        (false, true) => Some(StereoBalance::LeftSilent),
        (true, false) => Some(StereoBalance::RightSilent),
        (true, true) => Some(StereoBalance::Measured {
            right_minus_left_db: (10.0 * (r_energy.log10() - l_energy.log10())) as f32,
        }),
    }
}

/// Threshold (in dB) below which the L-R difference is considered negligible.
const DIFF_FLOOR_DB: f64 = -60.0;

/// Project threshold for a likely channel-polarity inversion. A strongly
/// negative whole-stream correlation detects R = -kL even when unequal channel
/// gains prevent near-total cancellation in mono. Less negative values remain
/// a mono-compatibility warning, not a polarity finding.
const INVERTED_CORRELATION: f64 = -0.95;

/// Correlation and a conservative polarity-inversion finding for two channels.
#[derive(Debug, Clone, Copy)]
pub struct PhaseAnalysis {
    /// Whole-stream L/R correlation in -1..1; absent when either channel is silent.
    pub correlation: Option<f32>,
    /// True when the channels are strongly opposed across the whole stream.
    pub likely_inverted: bool,
}

/// Measure phase correlation from accumulated channel energies. Absolute
/// polarity cannot be known without a reference recording;
/// this only compares the two channels to each other.
pub fn analyze_phase(l_energy: f64, r_energy: f64, cross_energy: f64) -> PhaseAnalysis {
    if !l_energy.is_finite()
        || !r_energy.is_finite()
        || !cross_energy.is_finite()
        || l_energy <= 0.0
        || r_energy <= 0.0
    {
        return PhaseAnalysis {
            correlation: None,
            likely_inverted: false,
        };
    }
    // Taking the roots separately avoids overflow/underflow in E_L * E_R.
    // Correlation has no absolute energy gate: finite non-zero float audio
    // must retain its coefficient when the same gain is applied to both sides.
    let correlation = (cross_energy / l_energy.sqrt() / r_energy.sqrt()).clamp(-1.0, 1.0);
    PhaseAnalysis {
        correlation: Some(correlation as f32),
        likely_inverted: correlation <= INVERTED_CORRELATION,
    }
}

/// Decide whether a >= 2 channel signal is really dual-mono, from accumulated
/// energies and the count of exactly equal decoded frames.
pub fn is_fake(
    diff_energy: f64,
    l_energy: f64,
    r_energy: f64,
    identical_frames: u64,
    total_frames: u64,
) -> bool {
    let sig_energy = l_energy + r_energy;
    if total_frames == 0
        || !diff_energy.is_finite()
        || !sig_energy.is_finite()
        || diff_energy < 0.0
        || l_energy < 0.0
        || r_energy < 0.0
        || sig_energy == 0.0
    {
        return false;
    }
    // Equality of two silent channels is not evidence of a mono programme.
    if identical_frames == total_frames {
        return true;
    }
    // The ratio is dimensionless: an absolute epsilon would change the
    // finding when the same finite gain is applied to both channels.
    let ratio_db = 10.0 * (diff_energy / sig_energy).max(1e-30).log10();
    ratio_db < DIFF_FLOOR_DB
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/stereo.rs"]
mod tests;
