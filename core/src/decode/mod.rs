//! Decoding audio into something the rest of the crate can analyze or play.
//!
//! One file per decode path, because they share the container-probing step and
//! almost nothing else:
//!
//! * [`stream`] — the generic path. Symphonia decodes any supported format and
//!   the samples are streamed into a [`StreamAnalyzer`], never held whole.
//! * [`flac`] — FLAC's fused path: one pass that feeds the analyzer *and*
//!   computes the STREAMINFO MD5 over the exact original integers.
//! * [`flac_md5`] — the verdict that pass produces ([`FlacMd5Status`]). It
//!   lives here rather than under `analysis/` because this is where it is
//!   decided: the MD5 comparison is part of the FLAC decode, by design, so
//!   the file is read once for both the hash and the measurements.
//! * [`dsd_native`] — shared native DSD64/128 wideband measurement input.
//! * [`dsd`] — optional legacy external input for other DSD profiles.
//! * [`playback`] — decoding for the preview player rather than for analysis:
//!   whole-file and progressive variants, no analyzer involved.
//! * [`probe`] — the shared "open the file, find its default track" step, plus
//!   the header-only [`probe_info`].
//! * [`detect_container`] — what the file *actually* is, from its magic bytes, versus
//!   what its extension claims.
//!
//! Every path exposes audio as normalized `f32` for spectral analysis.
//! Integer PCM sources also supply exact integers directly to the bit-depth
//! measurement, without a float round-trip that could discard low bits.
//!
//! [`StreamAnalyzer`]: crate::analysis::analyzer::StreamAnalyzer

pub mod flac_md5;
mod flac_metadata;
mod flac_reader;

use crate::analysis::analyzer::StreamAnalyzer;
pub use flac_md5::FlacMd5Status;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use flac_metadata::flac_packet_stats;
#[cfg(target_arch = "wasm32")]
pub(crate) use flac_metadata::{metadata_bytes, packet_stats};
#[cfg(target_arch = "wasm32")]
pub(crate) use flac_reader::analyze_reader;

#[cfg(not(target_arch = "wasm32"))]
pub mod additional;
#[cfg(not(target_arch = "wasm32"))]
pub mod container;
#[cfg(not(target_arch = "wasm32"))]
pub mod dsd;
#[cfg(not(target_arch = "wasm32"))]
pub mod dsd_native;
#[cfg(not(target_arch = "wasm32"))]
pub mod flac;
#[cfg(not(target_arch = "wasm32"))]
pub mod pcm;
#[cfg(not(target_arch = "wasm32"))]
pub mod playback;
#[cfg(not(target_arch = "wasm32"))]
pub mod probe;
#[cfg(not(target_arch = "wasm32"))]
pub mod stream;
#[cfg(not(target_arch = "wasm32"))]
mod wavpack;

#[cfg(not(target_arch = "wasm32"))]
use std::{ffi::OsStr, process::Command};

#[cfg(not(target_arch = "wasm32"))]
pub(crate) use self::{
    dsd_native::decode_and_analyze_dsd_selected,
    flac::{decode_and_analyze_flac_selected, verify_flac_md5_cancellable},
    playback::decode_to_pcm_cancellable,
    stream::decode_and_analyze_selected,
};

#[cfg(not(target_arch = "wasm32"))]
pub use self::{
    container::{detect_container, ext_canonical, has_dsd_signature},
    dsd::decode_and_analyze_dsd,
    flac::{
        decode_and_analyze_flac, decode_flac_to_pcm, flac_md5_signature, is_flac_source,
        verify_flac_md5,
    },
    flac_md5::compute_flac_md5,
    pcm::visit_pcm,
    playback::{decode_to_pcm, PcmAudio, PcmStreamDecoder},
    probe::probe_info,
    stream::decode_and_analyze,
};

#[cfg(not(target_arch = "wasm32"))]
/// Start an FFmpeg command restricted to local files and pipes.
///
/// Container probing can otherwise follow embedded network references even
/// when its initial input is a local file. Analysis and spectrogram callers
/// share this restriction, then append their own input/output arguments.
pub fn local_ffmpeg_command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    command.args(["-protocol_whitelist", "file,pipe"]);
    command
}

/// Totals for the selected audio track, excluding container metadata.
#[derive(Debug, Default)]
pub(crate) struct PacketStats {
    pub frames: u64,
    pub audio_bytes: u64,
    pub untrimmed_frames: u64,
}

/// Lightweight header information obtained without decoding the whole file.
#[derive(Debug, Clone)]
pub struct BasicInfo {
    /// Sample rate declared by the header, in Hz.
    pub sample_rate: u32,
    /// Channel count declared by the header.
    pub channels: usize,
    /// Bit depth declared by the header, when the format has one.
    pub bits: Option<u32>,
    /// Human-readable format label (e.g. "FLAC", "DSF").
    pub format: String,
}

/// Result of decoding a file: metadata plus a fully-fed analyzer ready for
/// [`StreamAnalyzer::finish`].
pub struct DecodeOutcome {
    /// Human-readable format label (e.g. "FLAC", "DSF").
    pub format: String,
    /// The codec inside `format`, when Symphonia can name it and it isn't
    /// just repeating `format` — see [`crate::types::FileAnalysis::codec`].
    /// Only the generic Symphonia path ([`stream::decode_and_analyze`])
    /// populates this; FLAC's fused path and the DSD/ffmpeg path leave it
    /// `None`.
    pub codec: Option<String>,
    /// Sample rate actually decoded, in Hz.
    pub sample_rate: u32,
    /// Channel count actually decoded.
    pub channels: usize,
    /// Bit depth declared by the container, when it has one (DSD and some
    /// float formats don't).
    pub declared_bits: Option<u32>,
    /// Track length in seconds.
    pub duration_secs: f64,
    /// The analyzer, fed with every decoded sample and ready to be finished.
    pub analyzer: StreamAnalyzer,
}

/// A padding verdict requires actual samples and must not describe a prefix
/// as the whole file when the container declares that samples are missing.
pub(super) fn validate_decoded_frames(
    frames: u64,
    declared_frames: Option<u64>,
) -> Result<(), crate::AnalysisError> {
    if frames == 0 {
        return Err(crate::AnalysisError::Decode("no audio data decoded".into()));
    }
    if declared_frames.is_some_and(|declared| frames < declared) {
        return Err(crate::AnalysisError::Decode(
            "incomplete audio stream".into(),
        ));
    }
    Ok(())
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) mod measure;
