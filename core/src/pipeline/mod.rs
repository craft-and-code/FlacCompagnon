//! End-to-end analysis of one file: pick a decode path, run the streaming
//! analyzer over it, and turn the raw measurements into a verdict.
//!
//! This is the orchestration layer. Every measurement it uses comes from
//! elsewhere ([`analyzer`](crate::analysis::analyzer) and the per-metric modules), and
//! the verdict logic lives in [`crate::analysis::detections`] — what happens
//! here is choosing *which* path a file takes and assembling the result.
//!
//! This file holds the PCM path (FLAC's fused pass, or the generic Symphonia
//! one); the DSD path is `dsd`, which shares almost nothing with it, and the
//! filesystem-level parts of the record (size, modification time, the
//! whole-file fingerprints, the bitrate derived from them) are `record`.
//!
//! [`analyze_file`] never returns an `Err`: a file that cannot be decoded comes
//! back with [`FileAnalysis::error`] set and best-effort defaults elsewhere, so
//! one bad file never aborts a batch.

mod additional;
mod dsd;
mod measurements;
mod record;
mod source;
pub mod stage;
use measurements::apply_outcome;
pub mod transcode;

use std::path::Path;

use crate::analysis::lossy::is_lossy_codec;
use crate::decode;
use crate::decode::FlacMd5Status;
use crate::types::{FileAnalysis, ScanOptions};
use crate::{AnalysisKind as Kind, AnalysisSelection};
use record::bitrate_kbps;
use source::analyze_selected_cancellable;

/// Analyze a single audio file end-to-end.
///
/// The file is opened **read-only** and never modified. This never panics and
/// never returns an `Err`.
///
/// ```no_run
/// use std::path::Path;
/// use flaccompagnon_core::{analyze_file, FlacMd5Status, ScanOptions};
///
/// let r = analyze_file(Path::new("track.flac"), &ScanOptions::default());
///
/// // The three authenticity detections are independent: a file may trip none,
/// // one, or several of them.
/// println!("upscaled:   {}", r.detections.upscaling);
/// println!("upsampled:  {}", r.detections.upsampling);
/// println!("transcoded: {}", r.detections.transcoding);
///
/// // Integrity extras.
/// if matches!(r.flac_md5, Some(FlacMd5Status::Mismatch)) {
///     println!("the decoded audio does not match the stored MD5!");
/// }
/// if let Some(dr) = r.dr_db {
///     println!("dynamic range: {dr:.1} dB");
/// }
/// ```
pub fn analyze_file(path: &Path, opts: &ScanOptions) -> FileAnalysis {
    analyze_file_cancellable(path, opts, &|| false)
}

/// Analyze a file with cancellation checkpoints during fingerprinting,
/// progressive decoding and codec sweeps.
pub fn analyze_file_cancellable(
    path: &Path,
    opts: &ScanOptions,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> FileAnalysis {
    analyze_selected_cancellable(path, opts, AnalysisSelection::all(), cancelled)
}

/// Execute only the requested measurements and their decode dependencies.
/// No selected measurement means metadata only; existing APIs still select all.
pub fn analyze_file_selected(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
) -> FileAnalysis {
    analyze_selected_cancellable(path, opts, selection, &|| false)
}

/// [`analyze_file_selected`] with the cancellation checkpoints of
/// [`analyze_file_cancellable`]; the desktop app's "checks to run" choice.
pub fn analyze_file_selected_cancellable(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> FileAnalysis {
    analyze_selected_cancellable(path, opts, selection, cancelled)
}

/// Build a list row from filesystem metadata and the container header, without
/// decoding audio, calculating fingerprints or running any checks.
pub fn list_file(path: &Path) -> FileAnalysis {
    let (mut file, _) = record::skeleton(path, false, &|| false);
    file.format = decode::ext_canonical(path).unwrap_or_default().into();
    flag_container_mismatch(path, &mut file, true);
    file.analyses_run = Some(Vec::new());
    file.decoder_provenance = None;
    file
}

fn analyze_contents(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
    mut result: FileAnalysis,
) -> FileAnalysis {
    if cancelled() {
        result.error = Some("decode error: cancelled".into());
        result.restrict_to(selection);
        return result;
    }

    stage::enter(stage::Stage::Probing);
    let dsd_input = decode::has_dsd_signature(path);
    let native = additional::probe(path, selection, dsd_input);
    let is_flac = match decode::is_flac_source(path) {
        Ok(value) => value && !dsd_input,
        Err(error) => {
            result.error = Some(error.to_string());
            if selection.enabled(Kind::FlacMd5) {
                result.flac_md5 = Some(FlacMd5Status::Error(error.to_string()));
            }
            result.restrict_to(selection);
            return result;
        }
    };

    if !selection.audio() {
        if is_flac && selection.enabled(Kind::FlacMd5) {
            match decode::verify_flac_md5_cancellable(path, opts.verify_flac_md5, cancelled) {
                Ok(status) => result.flac_md5 = Some(status),
                Err(error) => {
                    result.error = Some(error.to_string());
                    result.flac_md5 = Some(FlacMd5Status::Error(error.to_string()));
                }
            }
        }
        flag_container_mismatch(path, &mut result, true);
        result.restrict_to(selection);
        return result;
    }

    // The real signature selects DSD analysis; an incorrect extension remains
    // a reported mismatch, not a reason to send DSD to a PCM/FLAC decoder.
    if dsd_input {
        stage::enter(stage::Stage::Decoding);
        dsd::analyze(path, opts, &mut result, selection, cancelled);
        flag_container_mismatch(path, &mut result, false);
        result.restrict_to(selection);
        return result;
    }

    match native {
        Ok(Some(source)) => {
            stage::enter(stage::Stage::Decoding);
            additional::analyze(source, &mut result, selection, cancelled);
            flag_container_mismatch(path, &mut result, false);
            return result;
        }
        Err(error) => {
            result.error = Some(crate::AnalysisError::Decode(error.to_string()).to_string());
            result.restrict_to(selection);
            return result;
        }
        Ok(None) => {}
    }

    // Single decode pass. FLAC files go through the fused claxon path, which
    // feeds the analyzer AND hashes the MD5 from the same decoded samples —
    // nothing is decoded twice. If that fast path fails (corrupt or misnamed
    // file), fall back to symphonia so the analysis still happens; the MD5
    // column then reports the error.
    let mut flac_md5_status: Option<FlacMd5Status> = None;
    stage::enter(stage::Stage::Decoding);
    let decoded = if is_flac {
        match decode::decode_and_analyze_flac_selected(
            path,
            opts.verify_flac_md5 && selection.enabled(Kind::FlacMd5),
            selection,
            cancelled,
        ) {
            Ok((outcome, md5)) => {
                flac_md5_status = Some(md5);
                let packets = decode::flac_packet_stats(path, result.size_bytes, &outcome);
                Ok((outcome, packets))
            }
            Err(error) if cancelled() => Err(error),
            Err(e) => {
                let shared_fallback = matches!(e, crate::AnalysisError::Unsupported(_))
                    || decode::detect_container(path) != Some("FLAC");
                flac_md5_status = Some(if shared_fallback && selection.enabled(Kind::FlacMd5) {
                    decode::verify_flac_md5_cancellable(path, opts.verify_flac_md5, cancelled)
                        .unwrap_or_else(|error| FlacMd5Status::Error(error.to_string()))
                } else {
                    FlacMd5Status::Error(e.to_string())
                });
                decode::decode_and_analyze_selected(path, selection, cancelled)
            }
        }
    } else {
        decode::decode_and_analyze_selected(path, selection, cancelled)
    };

    // Sigma-delta noise heritage of a DSD master, when found in hi-res PCM.
    let mut dsd_heritage: Option<f32> = None;
    match decoded {
        Ok((outcome, packets)) => {
            // Computed here, not inside `apply_outcome`: that function maps a
            // finished decode onto the result and has no business opening a
            // file. This is the only caller that knows the path.
            //
            // Two similar names on the next line, deliberately spelled out:
            // `transcode::detect` is this module's own bridge (decode, then
            // ask), while `crate::transcode` is the detector crate-module it
            // bridges to.
            let transcoded = if selection.enabled(Kind::Authenticity)
                && !outcome.codec.as_deref().is_some_and(is_lossy_codec)
            {
                stage::enter(stage::Stage::TranscodingSearch);
                Some(transcode::detect(
                    path,
                    &crate::transcode::AacParams::default(),
                    &crate::transcode::Mp3Params::default(),
                    cancelled,
                ))
            } else {
                None
            };
            dsd_heritage = apply_outcome(outcome, &mut result, transcoded, packets);
        }
        Err(e) => result.error = Some(e.to_string()),
    }

    // Real container from magic bytes; flag a mismatch with the extension.
    flag_container_mismatch(path, &mut result, true);

    // FLAC MD5 signature, computed during the single decode pass above.
    if is_flac {
        result.flac_md5 = flac_md5_status;
    }

    if selection.enabled(Kind::Authenticity) {
        result.badge = hires_badge(&result, dsd_heritage);
    }
    result.bitrate_kbps = result
        .bitrate_kbps
        .or_else(|| bitrate_kbps(result.size_bytes, result.duration_secs));
    result.restrict_to(selection);
    result
}

/// Compare the container the magic bytes say this is against what the
/// extension claims. `overwrite_format` is false on the DSD path, where
/// `format` already holds the more informative "DSD64" style label.
///
/// Only actually overwrites `result.format` when the extension turns out to
/// have lied about the container (`ext_mismatch`) or wasn't recognized at
/// all — otherwise `result.format` already carries `format_label`'s richer,
/// codec-aware value (e.g. "AAC/MP4" vs "ALAC/MP4", see its doc comment) and
/// `detected` here is only ever the bare container name ("MP4" either way),
/// which would silently downgrade a correct, more specific label back to a
/// less specific — but not wrong — one on every single file, mismatch or
/// not. This used to do exactly that unconditionally.
fn flag_container_mismatch(path: &Path, result: &mut FileAnalysis, overwrite_format: bool) {
    let Some(detected) = decode::detect_container(path) else {
        return;
    };
    let expected = decode::ext_canonical(path);
    if let Some(expected) = expected {
        result.ext_mismatch = detected != expected;
    }
    if overwrite_format && (expected.is_none() || result.ext_mismatch) {
        result.format = detected.to_string();
    }
}

/// Verified Hi-Res badge: hi-res specs that no detection contradicts.
fn hires_badge(result: &FileAnalysis, dsd_heritage: Option<f32>) -> Option<String> {
    let hires_specs = result.sample_rate > 48_000 || result.declared_bits.is_some_and(|b| b > 16);
    let lossy_codec = result.codec.as_deref().is_some_and(is_lossy_codec);
    if !hires_specs
        || lossy_codec
        || result.error.is_some()
        || result.detections.is_digital_silence()
        || result.detections.upscaling
        || result.detections.upsampling
        || result.detections.transcoding
    {
        return None;
    }
    Some(if dsd_heritage.is_some() {
        // Hi-res PCM carrying the sigma-delta noise signature of a DSD master.
        "Hi-Res (DSD source)".to_string()
    } else {
        "Hi-Res".to_string()
    })
}

#[cfg(test)]
#[path = "../../tests/unit/pipeline/mod.rs"]
mod tests;
