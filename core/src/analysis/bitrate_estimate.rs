//! The bitrate a file's audio is worth, next to the bitrate it has.
//!
//! Every analyzed file gets one number to compare with its own bitrate. The
//! two agree unless something contradicts the file: encoders low-pass their
//! input harder at lower bitrates, and what a lowpass removed no later
//! encode brings back, so a 320 kbps MP3 made from a 128 kbps one still stops
//! where the 128 did.
//!
//! The estimate is an upper bound read from the band edge, never a
//! measurement: the lowpass is the encoder's own choice and differs between
//! encoders (Apple AAC at 128 kbps keeps 2 kHz more than FFmpeg's). It only
//! speaks when the edge is as abrupt as an encoder's; treble that fades says
//! nothing about a bitrate.
//!
//! The reference edges are not taken from another tool. They are this crate's
//! own cutoff measurement of the synthetic source built by
//! `tools/test-corpus/make.sh` (12 s of pink noise, tones and a sweep at
//! 44.1 kHz stereo), measured on 2026-12-20 and 2026-12-25.

use serde::{Deserialize, Serialize};

use super::spectrum::BandEdge;
use crate::FileAnalysis;

/// A reference encode: bitrate in kbps and measured edge in Hz. Encodes that
/// keep the full band (LAME V0, FFmpeg AAC from 224 kbps, Apple AAC at 256,
/// Vorbis from q6) have no edge to list.
type Reference = (u32, f64);

const MP3_REFERENCES: &[Reference] = &[
    // LAME CBR; 3.100 (through FFmpeg) and 4.1 agreed to the hertz.
    (96, 15_207.0),
    (112, 15_455.0),
    (128, 16_844.0),
    (160, 17_523.0),
    (192, 18_906.0),
    (224, 19_606.0),
    (256, 19_611.0),
    (320, 20_284.0),
    // LAME 3.100 VBR: V3 falls between the 160 and 192 lowpasses. LAME gives
    // its typical range as 150-195 kbps, so a genuine V3 belongs with 192.
    (192, 18_217.0),
];

/// The bound must hold for every encoder measured.
const AAC_REFERENCES: &[Reference] = &[
    // FFmpeg 9.1.
    (96, 16_478.0),
    (128, 16_618.0),
    (160, 19_240.0),
    // FFmpeg 6.1, whose 192 kbps lowpass is where 9.1 puts 160.
    (96, 16_581.0),
    (128, 17_313.0),
    (160, 19_191.0),
    (192, 19_380.0),
    // Apple (`afconvert`, CBR).
    (96, 15_800.0),
    (128, 18_659.0),
    (160, 19_229.0),
    (192, 19_762.0),
];

/// libvorbis 1.3 q0 to q4, by nominal bitrate. q5 (20.4 kHz) is left out: an
/// edge that high is as likely to be the master's own filter.
const VORBIS_REFERENCES: &[Reference] = &[
    (64, 15_235.0),
    (80, 15_929.0),
    (96, 16_634.0),
    (112, 17_334.0),
    (128, 19_035.0),
];

/// Slope that only a filter has. Measured across the edge with
/// [`edge_drop`](super::spectrum::edge_drop): 42-102 dB for the reference
/// encodes, 66-68 dB for MP3 and AAC decoded to 16-bit FLAC, against 6 dB for
/// a 48 dB/octave roll-off. 20 dB would take about 170 dB/octave.
const ENCODER_DROP_DB: f32 = 20.0;

/// An edge this close below a reference still counts as that reference: the
/// cutoff search moves in FFT-bin steps (about 5 Hz at 44.1 kHz), programme
/// material shifts it by a few bins and a 48 kHz encode by up to 260 Hz.
const MATCH_MARGIN_HZ: f64 = 300.0;

/// A bitrate at least this many times the bound contradicts it. 1.2 separates
/// 320 from a 256 bound, keeps a 224 kbps file (which shares the 256 edge)
/// quiet, and leaves room for VBR files above their preset's average.
const CONTRADICTION_RATIO: f64 = 1.2;

/// Without a codec lattice, a lossless file's edge at 20 kHz proves nothing:
/// converters and mastering filters cut there too. Only narrower ones, up to
/// this class, are reported.
const UNCONFIRMED_MAX_KBPS: u32 = 256;

/// What a confirmed MP3 or AAC source is worth at most when its bandwidth
/// narrows it no further: the highest MP3 bitrate, and about the highest AAC
/// one in circulation.
const LOSSY_MAX_KBPS: u32 = 320;

/// Why the estimate is what it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EstimateBasis {
    /// Nothing contradicts the file's own bitrate; the estimate repeats it.
    Consistent,
    /// The bandwidth, or a codec lattice in a lossless file, points to a
    /// lower bitrate.
    Lower,
    /// A lossless file stops as abruptly as a lossy encode, but no codec
    /// lattice confirms it. A filter in the recording can do the same.
    LowerUnconfirmed,
    /// The bandwidth cannot be read against the references for this file; the
    /// estimate repeats its own bitrate.
    Untested,
}

impl EstimateBasis {
    /// The name used in JSON and CSV reports.
    pub fn name(self) -> &'static str {
        match self {
            Self::Consistent => "consistent",
            Self::Lower => "lower",
            Self::LowerUnconfirmed => "lower_unconfirmed",
            Self::Untested => "untested",
        }
    }
}

/// The number shown as "Est. bitrate". Never above the file's own bitrate.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BitrateEstimate {
    /// Estimated bitrate in kbps.
    pub kbps: u32,
    /// What it rests on.
    pub basis: EstimateBasis,
    /// The lowpass that set a lower number, in Hz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lowpass_hz: Option<f64>,
}

impl BitrateEstimate {
    fn repeating(kbps: u32, basis: EstimateBasis) -> Self {
        Self {
            kbps,
            basis,
            lowpass_hz: None,
        }
    }
}

/// A lowpass and the highest bitrate it is typical of.
struct Limit {
    hz: f64,
    kbps: u32,
}

/// What the edge says against `references`: `None` when it is not as abrupt
/// as an encoder's, or is above every reference and so limits nothing.
fn limit(edge: BandEdge, references: &[&[Reference]]) -> Option<Limit> {
    let all = || references.iter().copied().flatten().copied();
    let widest = all().map(|(_, hz)| hz).fold(0.0, f64::max);
    if edge.drop_db < ENCODER_DROP_DB || edge.hz > widest + MATCH_MARGIN_HZ {
        return None;
    }
    all()
        .filter(|&(_, hz)| hz <= edge.hz + MATCH_MARGIN_HZ)
        .map(|(kbps, _)| kbps)
        .max()
        // Narrower than every reference: lower than the lowest one measured.
        .or_else(|| all().map(|(kbps, _)| kbps).min())
        .map(|kbps| Limit { hz: edge.hz, kbps })
}

fn contradicts(bitrate_kbps: u32, limit: &Limit) -> bool {
    f64::from(bitrate_kbps) >= f64::from(limit.kbps) * CONTRADICTION_RATIO
}

fn estimate_lossy(file: &FileAnalysis, codec: &str, bitrate_kbps: u32) -> BitrateEstimate {
    let references = match codec {
        "MP3" => MP3_REFERENCES,
        "AAC" => AAC_REFERENCES,
        "Vorbis" => VORBIS_REFERENCES,
        // Opus keeps 20 kHz from 64 kbps up (measured with libopus); the
        // others have no reference encodes.
        _ => return BitrateEstimate::repeating(bitrate_kbps, EstimateBasis::Untested),
    };
    let covered = file.channels == 2 && matches!(file.sample_rate, 44_100 | 48_000);
    let Some(edge) = file.band_edge.filter(|_| covered) else {
        return BitrateEstimate::repeating(bitrate_kbps, EstimateBasis::Untested);
    };
    match limit(edge, &[references]).filter(|limit| contradicts(bitrate_kbps, limit)) {
        Some(limit) => BitrateEstimate {
            kbps: limit.kbps,
            basis: EstimateBasis::Lower,
            lowpass_hz: Some(limit.hz),
        },
        None => BitrateEstimate::repeating(bitrate_kbps, EstimateBasis::Consistent),
    }
}

fn estimate_lossless(file: &FileAnalysis, bitrate_kbps: u32) -> BitrateEstimate {
    let edge = file
        .band_edge
        .filter(|_| file.channels == 2 && file.sample_rate >= 44_100);
    // The lattice search does not reliably tell MP3 from AAC (an FFmpeg AAC
    // transcode can clear the MP3 threshold alone), so the bound must hold
    // for both families.
    let limit = edge.and_then(|edge| limit(edge, &[MP3_REFERENCES, AAC_REFERENCES]));
    if file.detections.transcoding {
        return BitrateEstimate {
            kbps: limit
                .as_ref()
                .map_or(LOSSY_MAX_KBPS, |limit| limit.kbps)
                .min(bitrate_kbps),
            basis: EstimateBasis::Lower,
            lowpass_hz: limit.map(|limit| limit.hz),
        };
    }
    match limit
        .filter(|limit| limit.kbps <= UNCONFIRMED_MAX_KBPS && contradicts(bitrate_kbps, limit))
    {
        Some(limit) => BitrateEstimate {
            kbps: limit.kbps,
            basis: EstimateBasis::LowerUnconfirmed,
            lowpass_hz: Some(limit.hz),
        },
        None if edge.is_some() => {
            BitrateEstimate::repeating(bitrate_kbps, EstimateBasis::Consistent)
        }
        None => BitrateEstimate::repeating(bitrate_kbps, EstimateBasis::Untested),
    }
}

impl FileAnalysis {
    /// Recompute [`Self::bitrate_estimate`] from the stored bitrate, band
    /// edge and verdict, so reused rows and imported reports agree with them.
    /// `None` when the spectrum was not measured or the bitrate is unknown.
    pub(crate) fn refresh_bitrate_estimate(&mut self) {
        let lossy = self
            .codec
            .as_deref()
            .filter(|codec| super::lossy::is_lossy_codec(codec));
        self.bitrate_estimate = self
            .bitrate_kbps
            .filter(|_| self.error.is_none() && self.cutoff_hz.is_some())
            .map(|bitrate| match lossy {
                Some(codec) => estimate_lossy(self, codec, bitrate),
                None => estimate_lossless(self, bitrate),
            });
    }
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/bitrate_estimate.rs"]
mod tests;
