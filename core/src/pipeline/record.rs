//! Assembling the `FileAnalysis` record itself — the parts that describe the
//! file rather than the audio inside it.
//!
//! Split out of `pipeline` because they answer a different question and change
//! for different reasons: `pipeline` decides *which decode path a file takes*
//! and what the measurements mean, while everything here is filesystem
//! metadata and arithmetic over it — size, modification time, fingerprints,
//! the bitrate that falls out of size and duration. None of it needs a decoder,
//! and all of it must work on a file that fails to decode at all.

use std::path::Path;

use crate::analysis::detections::Detections;
use crate::types::{ClippingInfo, FileAnalysis};

/// The record we can already fill in before decoding anything, so an
/// unreadable file still produces a useful row.
pub(super) fn skeleton(
    path: &Path,
    fingerprints: bool,
    cancelled: &dyn Fn() -> bool,
) -> (FileAnalysis, Option<std::fs::Metadata>) {
    // Read once, up front, from the filesystem: available even for a file
    // whose audio fails to decode, so an unreadable track still reports an
    // honest size (and modification time) in the table. One `metadata` call
    // rather than two separate ones for size and mtime.
    let meta = std::fs::metadata(path);
    let digest = fingerprints.then(|| crate::hash::file_digest_cancellable(path, cancelled));
    // A fingerprints-only request has no later decoder to report read failures.
    let error = meta.as_ref().err().map(ToString::to_string).or_else(|| {
        digest
            .as_ref()
            .and_then(|result| result.as_ref().err())
            .map(ToString::to_string)
    });
    let meta = meta.ok();
    let digest = digest.and_then(Result::ok);
    let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let modified = meta.as_ref().and_then(crate::source_modified_time);

    let result = FileAnalysis {
        album_loudness: None,
        decoder_provenance: Some(crate::provenance::DECODER_PROVENANCE.into()),
        analyses_run: None,
        path: path.to_string_lossy().to_string(),
        file_name: path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string(),
        format: String::new(),
        codec: None,
        ext_mismatch: false,
        sample_rate: 0,
        channels: 0,
        declared_bits: None,
        duration_secs: 0.0,
        samples_per_channel: None,
        size_bytes,
        bitrate_kbps: None, // filled in once `duration_secs` is known — see `analyze_file`
        lossy_bandwidth_checked: false,
        lossy_bandwidth_hint: None,
        band_edge: None,
        bitrate_estimate: None,
        modified_unix: modified.map(|(seconds, _)| seconds),
        modified_subsec_nanos: modified.map(|(_, nanos)| nanos),
        detections: Detections::not_analyzed(),
        signal_revision: Some(crate::provenance::SIGNAL_REVISION),
        cutoff_hz: None,
        cutoff_ratio: None,
        spectral_rolloff_85_hz: None,
        real_bit_depth: None,
        bit_depth_evidence: None,
        bit_depth_revision: Some(crate::provenance::BIT_DEPTH_REVISION),
        lattice_score: None,
        fake_stereo: None,
        phase_correlation: None,
        phase_inverted: None,
        stereo_balance: None,
        stereo_side_mid: None,
        stereo_mid_side_energy: None,
        high_frequency_stereo: None,
        dc_offset: None,
        local_phase: None,
        badge: None,
        clipping: ClippingInfo::unmeasured(),
        pcm_range: None,
        rms_dbfs: None,
        crest_factor_db: None,
        noise_floor: None,
        dr_db: None,
        integrated_lufs: None,
        loudness_peaks: None,
        loudness_range_lu: None,
        discontinuities: None,
        flac_md5: None,
        // Computed here, beside `size_bytes` and `modified_unix`, and for the
        // same reason: it describes the file as an object rather than the
        // audio inside it, so a track that fails to decode still gets an
        // honest fingerprint. One extra read of the file — negligible next to
        // the spectral analysis and the lattice sweep that follow.
        file_md5: digest.as_ref().map(|d| d.md5.clone()),
        file_crc32: digest.as_ref().map(|d| d.crc32.clone()),
        error,
    };
    (result, meta)
}

/// Average bitrate in kbps of `size_bytes` played over `duration_secs` — the
/// audio packets when a decoder counted them, else the whole file. See
/// [`FileAnalysis::bitrate_kbps`].
pub(super) fn bitrate_kbps(size_bytes: u64, duration_secs: f64) -> Option<u32> {
    if duration_secs <= 0.0 {
        return None;
    }
    let kbps = (size_bytes as f64 * 8.0) / duration_secs / 1000.0;
    if kbps.is_finite() && kbps >= 0.0 {
        Some(kbps.round() as u32)
    } else {
        None
    }
}

#[cfg(test)]
#[path = "../../tests/unit/pipeline/record.rs"]
mod tests;
