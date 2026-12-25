//! One streaming validator feeds analysis and exact-integer visitors; keeping its
//! cancellation, frame coverage and MD5 finalization together prevents divergent EOF rules.
//! FLAC's fused decode path: one pass that feeds the streaming analyzer *and*
//! computes the STREAMINFO MD5 over the exact original integer samples.
//!
//! Fused because both need every sample of the file: doing them separately
//! would decode the whole track twice for no gain. claxon is used here rather
//! than Symphonia because it hands back the raw decoded integers, which is
//! what the MD5 and bit-depth measurement must use. Spectral analysis can
//! use normalized floats without discarding the raw integer evidence.

use std::path::Path;

#[path = "flac_integrity.rs"]
mod integrity;

use md5::{Digest, Md5};

use super::FlacMd5Status;
use super::{validate_decoded_frames, DecodeOutcome};
use crate::analysis::analyzer::StreamAnalyzer;
use crate::AnalysisError;

/// Decode a FLAC into an interleaved `f32` buffer using claxon.
///
/// # Why this exists next to the Symphonia path
///
/// [`super::decode_to_pcm`] normally goes through Symphonia, which handles
/// every format the app accepts. Symphonia is also the stricter of the two
/// FLAC readers, and it refuses streams that claxon and ffmpeg accept — a
/// STREAMINFO that reports a variable block size while the frame headers say
/// fixed, for one, which is a file this app used to produce itself (see
/// `convert::flac::declare_fixed_block_size`). That bug is fixed at the
/// source now, but files written before the fix are on users' disks, and the
/// transcoding detector reported them as un-analysable.
///
/// So FLAC — the format this app is named after and the one it is most often
/// pointed at — gets decoded by the same library that already decodes it for
/// analysis and MD5 verification everywhere else. Symphonia stays as the
/// fallback, which keeps a claxon-specific failure from being fatal either.
///
/// Deliberately *not* merged with [`decode_and_analyze_flac`]: that function
/// exists to hash and analyse in one pass and would have to grow a mode flag
/// and a discarded output to serve this caller. The two share a library, not
/// a reason to change.
pub fn decode_flac_to_pcm(path: &Path) -> Result<crate::decode::PcmAudio, AnalysisError> {
    decode_flac_to_pcm_cancellable(path, &|| false)
}

pub(crate) fn decode_flac_to_pcm_cancellable(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<crate::decode::PcmAudio, AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    let mut reader = open_flac(path)?;
    let info = reader.streaminfo();
    let (sample_rate, channels, _bits) = (
        info.sample_rate,
        info.channels as usize,
        info.bits_per_sample,
    );
    let mut samples: Vec<f32> = Vec::new();
    if let Some(total) = info.samples {
        reserve_pcm_hint(&mut samples, total, channels)?;
    }

    super::pcm::visit_flac_reader(
        &mut reader,
        &mut |packet| {
            samples.extend_from_slice(packet);
            Ok(())
        },
        cancelled,
    )?;
    Ok(crate::decode::PcmAudio {
        samples,
        sample_rate,
        channels,
    })
}

// A forged STREAMINFO count must not reserve gigabytes before any frame is
// validated. At most 4 MiB is allocated from the hint; real data can grow it.
fn reserve_pcm_hint(
    samples: &mut Vec<f32>,
    frames: u64,
    channels: usize,
) -> Result<(), AnalysisError> {
    let frames = usize::try_from(frames).unwrap_or(usize::MAX);
    samples
        .try_reserve_exact(frames.saturating_mul(channels).min(1 << 20))
        .map_err(|e| AnalysisError::Decode(format!("FLAC PCM allocation failed: {e}")))
}

/// Fused single-pass FLAC decode.
///
/// Correctness guarantees:
/// * The MD5 is hashed from claxon's raw decoded integers — no float
///   round-trip — using the exact layout mandated by the FLAC spec:
///   interleaved samples, each written as `ceil(bits/8)` little-endian
///   two's-complement bytes. Bit-identical to what `flac -t` verifies.
/// * The analyzer receives `s / 2^(bits-1)` as `f32`, which is exact for
///   FLAC's ≤ 24-bit integers (every such integer fits in the f32 mantissa),
///   plus the raw integers for effective-bit-depth analysis.
///
/// When `verify_md5` is false the hash comparison is skipped (the decode cost
/// is the same either way since analysis needs every sample).
pub fn decode_and_analyze_flac(
    path: &Path,
    verify_md5: bool,
) -> Result<(DecodeOutcome, FlacMd5Status), AnalysisError> {
    decode_and_analyze_flac_selected(path, verify_md5, crate::AnalysisSelection::all(), &|| false)
}

pub(crate) fn decode_and_analyze_flac_selected(
    path: &Path,
    verify_md5: bool,
    selection: crate::AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<(DecodeOutcome, FlacMd5Status), AnalysisError> {
    let decoded = decode_flac(path, verify_md5, Some(selection), cancelled)?;
    let analyzer = decoded.analyzer.ok_or_else(|| {
        AnalysisError::Decode("FLAC analysis did not produce measurements".into())
    })?;
    Ok((
        DecodeOutcome {
            format: "FLAC".to_string(),
            codec: None,
            sample_rate: decoded.sample_rate,
            channels: decoded.channels,
            declared_bits: Some(decoded.bits),
            duration_secs: decoded.duration_secs,
            analyzer,
        },
        decoded.md5,
    ))
}

/// Identify native or Ogg FLAC, retaining the declared `.flac` contract for malformed inputs.
/// Ogg codec admission reuses the shared container probe rather than inspecting packet bytes here.
pub fn is_flac_source(path: &Path) -> Result<bool, AnalysisError> {
    let declared_flac = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("flac"));
    if !path.metadata().is_ok_and(|metadata| metadata.is_file()) {
        return Ok(declared_flac);
    }
    let probe_is_flac = || {
        super::probe::probe(path, false)
            .map(|source| source.params.codec == symphonia::core::codecs::CODEC_TYPE_FLAC)
    };
    match super::detect_container(path) {
        Some("FLAC") => Ok(true),
        Some("OGG") => probe_is_flac(),
        // An ID3 prefix can precede FLAC. If the codec cannot be identified,
        // keep the declared FLAC validation so a malformed file still fails.
        Some("MP3") | None if declared_flac => Ok(probe_is_flac().unwrap_or(true)),
        _ => Ok(false),
    }
}

/// Verify only the decoded FLAC audio signature, without spectral analysis or
/// whole-file fingerprints. Missing signatures still require a successful decode.
pub fn verify_flac_md5(path: &Path, verify: bool) -> Result<FlacMd5Status, AnalysisError> {
    verify_flac_md5_cancellable(path, verify, &|| false)
}

pub(crate) fn verify_flac_md5_cancellable(
    path: &Path,
    verify: bool,
    cancelled: &dyn Fn() -> bool,
) -> Result<FlacMd5Status, AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    // Preserve the fused native reader's established admission. Ogg/prefixed
    // containers and features claxon explicitly cannot decode use the existing
    // shared validator; corruption is never retried with a different reader.
    if super::detect_container(path) != Some("FLAC") {
        return if verify {
            integrity::verify(path, cancelled)
        } else {
            integrity::signature(path)
        };
    }
    match decode_flac(path, verify, None, cancelled) {
        Ok(decoded) => Ok(decoded.md5),
        Err(AnalysisError::Unsupported(_)) => {
            if verify {
                integrity::verify(path, cancelled)
            } else {
                integrity::signature(path)
            }
        }
        Err(error) => Err(error),
    }
}

/// Inspect the stored FLAC MD5 without decoding. `Present` is not proof of
/// integrity; callers must still verify every frame before reporting a match.
pub fn flac_md5_signature(path: &Path) -> Result<FlacMd5Status, AnalysisError> {
    let reader = open_flac(path)?;
    Ok(if reader.streaminfo().md5sum == [0; 16] {
        FlacMd5Status::NoSignature
    } else {
        FlacMd5Status::Present
    })
}

pub(super) fn open_flac(path: &Path) -> Result<claxon::FlacReader<std::fs::File>, AnalysisError> {
    let reader = claxon::FlacReader::open(path)
        .map_err(|e| AnalysisError::Decode(format!("flac open failed: {e}")))?;
    let info = reader.streaminfo();
    if info.sample_rate == 0
        || info.channels == 0
        || info.bits_per_sample == 0
        || info.bits_per_sample > 32
    {
        return Err(AnalysisError::Decode("invalid FLAC stream info".into()));
    }
    Ok(reader)
}

struct FlacDecoded {
    sample_rate: u32,
    channels: usize,
    bits: u32,
    duration_secs: f64,
    frame_count: u64,
    analyzer: Option<StreamAnalyzer>,
    md5: FlacMd5Status,
}

fn decode_flac(
    path: &Path,
    verify_md5: bool,
    selection: Option<crate::AnalysisSelection>,
    cancelled: &dyn Fn() -> bool,
) -> Result<FlacDecoded, AnalysisError> {
    decode_flac_with_sink(path, verify_md5, selection, None, cancelled)
}

type IntegerSink<'a> = dyn FnMut(&[i32], &super::BasicInfo) -> Result<(), AnalysisError> + 'a;

/// Visit exact native FLAC samples through the existing MD5/length validator.
pub(crate) fn visit_flac_integer(
    path: &Path,
    sink: &mut IntegerSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(super::BasicInfo, u64, FlacMd5Status), AnalysisError> {
    let decoded = decode_flac_with_sink(path, true, None, Some(sink), cancelled)?;
    Ok((
        super::BasicInfo {
            sample_rate: decoded.sample_rate,
            channels: decoded.channels,
            bits: Some(decoded.bits),
            format: "FLAC".into(),
        },
        decoded.frame_count,
        decoded.md5,
    ))
}

fn decode_flac_with_sink(
    path: &Path,
    verify_md5: bool,
    selection: Option<crate::AnalysisSelection>,
    mut sink: Option<&mut IntegerSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<FlacDecoded, AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    let mut reader = open_flac(path)?;
    let info = reader.streaminfo();
    let sample_rate = info.sample_rate;
    let channels = info.channels as usize;
    let bits = info.bits_per_sample;
    let total_frames_hint = info.samples;
    let stored = info.md5sum;
    let has_signature = stored != [0u8; 16];

    let scale = 1.0f32 / (1u64 << (bits - 1)) as f32;
    let bytes_per_sample = bits.div_ceil(8) as usize;
    let mut hasher = (has_signature && verify_md5).then(Md5::new);

    let mut analyzer =
        selection.map(|selection| StreamAnalyzer::new_selected(channels, sample_rate, selection));
    let mut frame_f32 = vec![0.0f32; channels];
    let mut frame_i32 = vec![0i32; channels];
    let mut byte_row: Vec<u8> = Vec::new();
    let mut frame_count: u64 = 0;
    let mut native_packet = Vec::new();
    let basic = super::BasicInfo {
        sample_rate,
        channels,
        bits: Some(bits),
        format: "FLAC".into(),
    };

    let mut blocks = reader.blocks();
    let mut buffer: Vec<i32> = Vec::new();
    loop {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        native_packet.clear();
        let block = match blocks.read_next_or_eof(buffer) {
            Ok(Some(b)) => b,
            Ok(None) => break,
            Err(claxon::Error::Unsupported(feature)) => {
                return Err(AnalysisError::Unsupported(format!("FLAC: {feature}")));
            }
            // claxon predates the 32-bit frame-header code (RFC 9639 §9.1.4).
            // Route this profile through the shared verifier, which still
            // requires complete frames, valid CRCs and the original MD5.
            Err(claxon::Error::FormatError(_)) if bits == 32 => {
                return Err(AnalysisError::Unsupported("FLAC: 32-bit frames".into()));
            }
            Err(e) => return Err(AnalysisError::Decode(format!("flac decode error: {e}"))),
        };
        validate_block_channels(&block, channels)?;
        let n = block.duration() as usize;
        if hasher.is_some() {
            byte_row.clear();
            byte_row.reserve(n * channels * bytes_per_sample);
        }
        for t in 0..n {
            for c in 0..channels {
                let s = block_sample(&block, c, t)?;
                if sink.is_some() {
                    native_packet.push(s);
                }
                if selection.is_some() {
                    frame_i32[c] = s;
                    frame_f32[c] = s as f32 * scale;
                }
                if hasher.is_some() {
                    let le = (s as u32).to_le_bytes();
                    byte_row.extend_from_slice(&le[..bytes_per_sample]);
                }
            }
            if let Some(analyzer) = &mut analyzer {
                analyzer.push_frame(&frame_f32, Some(&frame_i32));
            }
            frame_count += 1;
        }
        if let Some(sink) = &mut sink {
            sink(&native_packet, &basic)?;
        }
        if let Some(h) = &mut hasher {
            h.update(&byte_row);
        }
        buffer = block.into_buffer();
    }
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    validate_decoded_frames(frame_count, total_frames_hint)?;

    let md5_status = if !has_signature {
        FlacMd5Status::NoSignature
    } else if let Some(h) = hasher {
        // `finalize` consumes the hasher, so this cannot be a match guard.
        if h.finalize().as_slice() == stored.as_slice() {
            FlacMd5Status::Match
        } else {
            FlacMd5Status::Mismatch
        }
    } else {
        // A signature is present but verification was not asked for.
        FlacMd5Status::Present
    };

    let duration_secs = total_frames_hint
        .map(|n| n as f64 / sample_rate as f64)
        .unwrap_or(frame_count as f64 / sample_rate as f64);

    Ok(FlacDecoded {
        frame_count,
        sample_rate,
        channels,
        bits,
        duration_secs,
        analyzer,
        md5: md5_status,
    })
}

pub(super) fn validate_block_channels(
    block: &claxon::frame::Block,
    channels: usize,
) -> Result<(), AnalysisError> {
    if block.channels() as usize != channels {
        return Err(AnalysisError::Decode(
            "FLAC channel count changed during decoding".into(),
        ));
    }
    Ok(())
}

pub(super) fn block_sample(
    block: &claxon::frame::Block,
    channel: usize,
    frame: usize,
) -> Result<i32, AnalysisError> {
    // `channel()` can panic, so validate against this block, not STREAMINFO.
    if channel >= block.channels() as usize {
        return Err(AnalysisError::Decode("invalid FLAC channel index".into()));
    }
    block
        .channel(channel as u32)
        .get(frame)
        .copied()
        .ok_or_else(|| AnalysisError::Decode("incomplete FLAC block".into()))
}

#[cfg(test)]
#[path = "../../tests/unit/decode/flac.rs"]
mod tests;
