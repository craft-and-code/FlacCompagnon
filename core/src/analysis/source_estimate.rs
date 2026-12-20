//! Which lossy bitrate a file's bandwidth is typical of.
//!
//! Encoders low-pass their input harder at lower bitrates, so the measured
//! cutoff of an MP3 or AAC stream — or of a lossless file the lattice search
//! traced to one — narrows down the bitrate it was encoded at. It narrows it
//! down only: the lowpass is the encoder's own choice and differs between
//! encoders (Apple AAC at 128 kbps keeps 2 kHz more than FFmpeg's), so the
//! answer is an upper bound, "at most about N kbps", never a measurement.
//!
//! The reference cutoffs are not taken from another tool. They are this
//! crate's own cutoff measurement of the synthetic corpus built by
//! `tools/test-corpus/make.sh` (12 s of pink noise, tones and a sweep at
//! 44.1 kHz stereo), measured on 2026-12-20 with LAME 3.100 (through FFmpeg)
//! and LAME 4.1 CBR, which agreed to the hertz, FFmpeg 9.1's native AAC and
//! Apple's AAC encoder (`afconvert`, CBR).

use serde::{Deserialize, Serialize};

/// The codec named for a lossless file whose lattice the transcoding search
/// found: the search cannot say which of the two it was.
pub const EITHER_CODEC: &str = "MP3 or AAC";

/// A reference encode: bitrate in kbps and measured cutoff in Hz, `None`
/// when that encode keeps the full band (no lowpass to measure).
type Reference = (u32, Option<f64>);

/// LAME CBR (3.100 and 4.1 measured identical).
const MP3_REFERENCES: &[Reference] = &[
    (96, Some(15_207.0)),
    (112, Some(15_455.0)),
    (128, Some(16_844.0)),
    (160, Some(17_523.0)),
    (192, Some(18_906.0)),
    (224, Some(19_606.0)),
    (256, Some(19_611.0)),
    (320, Some(20_284.0)),
];

/// FFmpeg AAC and Apple AAC together: the bound must hold for both.
const AAC_REFERENCES: &[Reference] = &[
    (96, Some(16_478.0)),
    (128, Some(16_618.0)),
    (160, Some(19_240.0)),
    (192, None),
    (256, None),
    (96, Some(15_800.0)),
    (128, Some(18_659.0)),
    (160, Some(19_229.0)),
    (192, Some(19_762.0)),
    (256, None),
];

/// A measured cutoff this close above a reference still counts as that
/// reference: the cutoff search moves in FFT-bin steps (about 11 Hz at
/// 44.1 kHz) and programme material shifts it by a few bins. LAME 96/112
/// (250 Hz apart) and 224/256 (5 Hz) therefore read as one class each, the
/// higher one; every other neighbour is at least 680 Hz apart.
const MATCH_MARGIN_HZ: f64 = 300.0;

/// A cutoff this close to Nyquist means no lowpass was found at all.
const FULL_BAND_MARGIN_HZ: f64 = 600.0;

/// A declared bitrate at least this many times the bound is called
/// inflated. 1.2 separates 320 from a 256 bound and keeps a 224 kbps file
/// (which shares the 256 cutoff) from being called inflated.
const INFLATED_RATIO: f64 = 1.2;

/// What the bandwidth says about the source bitrate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "kbps", rename_all = "snake_case")]
pub enum SourceBound {
    /// Bandwidth typical of this bitrate or lower.
    AtMost(u32),
    /// Wider than every band-limited reference but not full band.
    AtLeast(u32),
    /// No lowpass: the bandwidth says nothing about the bitrate.
    FullBand,
}

/// The estimate shown as "Est. source".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SourceEstimate {
    /// "MP3" or "AAC" for a lossy file's own codec, or
    /// [`EITHER_CODEC`] for a lossless file the transcoding search flagged.
    pub codec: String,
    /// The cutoff the estimate was read from, in Hz.
    pub cutoff_hz: f64,
    /// What that cutoff is typical of.
    pub bound: SourceBound,
    /// The lossy stream's own average audio bitrate, when the file is lossy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub declared_kbps: Option<u32>,
    /// Whether `declared_kbps` is well above what the bandwidth suggests.
    #[serde(default)]
    pub inflated: bool,
}

/// Estimate from a cutoff. `None` outside the profile the references cover
/// (stereo, 44.1/48 kHz, MP3 or AAC) or without a usable cutoff.
pub fn estimate(
    codec: &str,
    sample_rate: u32,
    channels: usize,
    cutoff_hz: Option<f64>,
    declared_kbps: Option<u32>,
) -> Option<SourceEstimate> {
    let references: Vec<Reference> = match codec {
        "MP3" => MP3_REFERENCES.to_vec(),
        "AAC" => AAC_REFERENCES.to_vec(),
        // Either codec: the bound must hold for both families.
        EITHER_CODEC => [MP3_REFERENCES, AAC_REFERENCES].concat(),
        _ => return None,
    };
    if !matches!(sample_rate, 44_100 | 48_000) || channels != 2 {
        return None;
    }
    let cutoff_hz = cutoff_hz.filter(|hz| hz.is_finite() && *hz > 0.0)?;
    let bound = bound_for(&references, cutoff_hz, f64::from(sample_rate) / 2.0);
    let inflated = match (bound, declared_kbps) {
        (SourceBound::AtMost(kbps), Some(declared)) => {
            f64::from(declared) >= f64::from(kbps) * INFLATED_RATIO
        }
        _ => false,
    };
    Some(SourceEstimate {
        codec: codec.to_string(),
        cutoff_hz,
        bound,
        declared_kbps,
        inflated,
    })
}

fn bound_for(references: &[Reference], cutoff_hz: f64, nyquist_hz: f64) -> SourceBound {
    if cutoff_hz >= nyquist_hz - FULL_BAND_MARGIN_HZ {
        return SourceBound::FullBand;
    }
    let matching = references
        .iter()
        .filter_map(|&(kbps, hz)| {
            hz.filter(|hz| *hz <= cutoff_hz + MATCH_MARGIN_HZ)
                .map(|_| kbps)
        })
        .max();
    let lowest = references.iter().map(|&(kbps, _)| kbps).min().unwrap_or(0);
    let widest = references
        .iter()
        .filter_map(|&(kbps, hz)| hz.map(|hz| (hz, kbps)))
        .max_by(|a, b| a.0.total_cmp(&b.0));
    match (matching, widest) {
        (Some(kbps), Some((widest_hz, widest_kbps))) if cutoff_hz > widest_hz + MATCH_MARGIN_HZ => {
            SourceBound::AtLeast(widest_kbps.max(kbps))
        }
        (Some(kbps), _) => SourceBound::AtMost(kbps),
        // Narrower than every reference: lower than the lowest one measured.
        (None, _) => SourceBound::AtMost(lowest),
    }
}

impl crate::FileAnalysis {
    /// Recompute [`Self::source_estimate`] from the stored cutoff, codec and
    /// verdict, so reused rows and older reports get one too. A lossy
    /// stream keeps the audio-packet bitrate its decode measured: the file's
    /// overall bitrate includes tags and artwork and would make a 128 kbps
    /// MP3 with a large cover look inflated.
    pub(crate) fn refresh_source_estimate(&mut self, audio_bitrate_kbps: Option<u32>) {
        // The bandwidth hint reads its cutoff at a higher floor that ignores
        // weak AAC residue; when it found one, that is the bandwidth to use.
        let cutoff = self
            .lossy_bandwidth_hint
            .as_ref()
            .map(|hint| hint.cutoff_hz)
            .or(self.cutoff_hz);
        let lossy = self
            .codec
            .as_deref()
            .filter(|codec| super::lossy::is_lossy_codec(codec));
        self.source_estimate = match lossy {
            Some(codec) => {
                let declared = audio_bitrate_kbps
                    .or(self.source_estimate.as_ref().and_then(|e| e.declared_kbps))
                    .or(self
                        .lossy_bandwidth_hint
                        .as_ref()
                        .map(|h| h.audio_bitrate_kbps));
                estimate(codec, self.sample_rate, self.channels, cutoff, declared)
            }
            // The lattice search does not reliably tell MP3 from AAC (an
            // FFmpeg AAC transcode can clear the MP3 threshold alone), so a
            // lossless file's bound must hold for both families.
            None if self.detections.transcoding && self.error.is_none() => {
                estimate(EITHER_CODEC, self.sample_rate, self.channels, cutoff, None)
            }
            None => None,
        };
    }
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/source_estimate.rs"]
mod tests;
