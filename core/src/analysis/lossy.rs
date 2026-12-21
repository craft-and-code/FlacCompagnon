//! Codec identity and a limited bandwidth cue for high-bitrate MP3/AAC.

use super::{analyzer::AnalysisSummary, detections::Detections, spectrum};
use crate::FileAnalysis;
use serde::{Deserialize, Serialize};

/// Measured values behind the optional bandwidth hint.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BandwidthHint {
    /// Average bitrate of the audio packets, excluding artwork and tags.
    pub audio_bitrate_kbps: u32,
    /// Effective cutoff in Hz at the hint’s spectral floor.
    pub cutoff_hz: f64,
    /// The bitrate class this cutoff is typical of (LAME's default lowpass),
    /// when it is clearly lower than the declared one. An estimate of the
    /// content, never a statement about the encoding history.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_like_kbps: Option<u32>,
}

/// Highest cutoff that still counts as a clear drop for a declared bitrate.
/// A genuine 320 kbps MP3 reaches about 20 kHz, so a cutoff below 19 kHz is
/// already unusual there; at 256 kbps the cue keeps its original 17 kHz.
fn cutoff_limit_hz(audio_bitrate_kbps: u32) -> f64 {
    if audio_bitrate_kbps >= 300 {
        19_000.0
    } else {
        17_000.0
    }
}

/// The bitrate class a cutoff is typical of, from LAME's default lowpass
/// (about 17 kHz at 128, 17.5 at 160 and 18.6 at 192 kbps).
pub(crate) fn content_like_kbps(cutoff_hz: f64) -> Option<u32> {
    match cutoff_hz {
        c if c <= 17_200.0 => Some(128),
        c if c <= 18_000.0 => Some(160),
        c if c <= 19_000.0 => Some(192),
        _ => None,
    }
}

pub(crate) fn is_lossy_codec(codec: &str) -> bool {
    matches!(
        codec,
        "AAC"
            | "MP1"
            | "MP2"
            | "MP3"
            | "Opus"
            | "Vorbis"
            | "Speex"
            | "Musepack"
            | "ADPCM"
            | "A-law"
            | "Mu-law"
    )
}

impl FileAnalysis {
    pub(crate) fn mark_lossy_codec(&mut self) {
        if let Some(codec) = self.codec.as_deref().filter(|codec| is_lossy_codec(codec)) {
            self.detections = Detections::lossy(codec);
            self.lattice_score = None;
            self.badge = None;
        }
    }
}

/// Whether a decoded codec can be assessed for an unusual bandwidth limit.
pub fn supports_bandwidth_check(codec: Option<&str>) -> bool {
    matches!(codec, Some("MP3" | "AAC"))
}

/// Show an effective-bandwidth measurement only for a clear drop in a narrow
/// profile. The limits describe the display policy for issue #5.
pub(crate) fn bandwidth_hint(
    file: &FileAnalysis,
    summary: &AnalysisSummary,
    audio_bitrate_kbps: Option<u32>,
) -> Option<BandwidthHint> {
    if !supports_bandwidth_check(file.codec.as_deref())
        || !matches!(file.sample_rate, 44_100 | 48_000)
        || file.channels != 2
        || file.duration_secs < 2.0
        || file.error.is_some()
    {
        return None;
    }
    let audio_bitrate_kbps = audio_bitrate_kbps.filter(|&bitrate| bitrate >= 256)?;
    let fft_size = summary.fft_size();
    // In the resampled AAC reference, very weak residual energy extends
    // above the strong band edge. Use a higher floor for this cue than for
    // the general cutoff column, then require a substantial spectral drop.
    let cutoff_hz =
        spectrum::cutoff_at_floor(&summary.spectrum_db, file.sample_rate, fft_size, -55.0).0;
    if !(1.0..=cutoff_limit_hz(audio_bitrate_kbps)).contains(&cutoff_hz) {
        return None;
    }
    let (drop_db, _) =
        spectrum::cutoff_context(&summary.spectrum_db, file.sample_rate, fft_size, cutoff_hz);
    (drop_db >= 20.0).then_some(BandwidthHint {
        audio_bitrate_kbps,
        cutoff_hz,
        content_like_kbps: content_like_kbps(cutoff_hz).filter(|&k| k < audio_bitrate_kbps),
    })
}
