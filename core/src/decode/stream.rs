//! The generic decode-and-analyze path: any format Symphonia supports, fed
//! frame by frame into a [`StreamAnalyzer`].
//!
//! FLAC does not come through here — it has a fused path ([`super::flac`])
//! that also computes the STREAMINFO MD5 in the same pass — but it is the
//! fallback when that path fails on a malformed FLAC.

use std::path::Path;

use symphonia::core::audio::AudioBufferRef;

use super::container::{codec_label, format_label};
use super::probe::{probe, validate_pcm_samples, InterleavedBuf, PacketStats};
use super::{validate_decoded_frames, DecodeOutcome};
use crate::analysis::analyzer::StreamAnalyzer;
use crate::AnalysisError;

/// Decode `path` and run streaming analysis over its samples.
pub fn decode_and_analyze(path: &Path) -> Result<DecodeOutcome, AnalysisError> {
    decode_and_analyze_selected(path, crate::AnalysisSelection::all(), &|| false)
        .map(|(outcome, _)| outcome)
}

pub(crate) fn decode_and_analyze_selected(
    path: &Path,
    selection: crate::AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<(DecodeOutcome, PacketStats), AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    let mut probed = probe(path, true)?;
    let sample_rate = probed.sample_rate()?;
    let channels = probed.channels()?;
    if sample_rate == 0 || channels == 0 {
        return Err(AnalysisError::Decode(
            "invalid audio stream parameters".into(),
        ));
    }
    let codec = codec_label(probed.params.codec).map(str::to_string);
    let declared_bits = probed.params.bits_per_sample;
    let declared_frames = aede_audio::decode::declared_pcm_frames(&probed.params)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?;
    let declared_duration = probed
        .params
        .n_frames
        .map(|n| n as f64 / sample_rate as f64)
        .unwrap_or(0.0);

    // Symphonia integer conversion aligns samples to 32 bits. Restore the
    // declared width without a float round-trip, which erases low bits >24.
    let int_shift = declared_bits
        .filter(|b| (1..=32).contains(b))
        .map(|b| 32 - b);

    let mut analyzer = StreamAnalyzer::new_selected(channels, sample_rate, selection);
    let mut buf = InterleavedBuf::<f32>::default();
    let mut int_buf = InterleavedBuf::<i32>::default();
    let mut int_packet: Vec<i32> = Vec::new();
    let mut saw_integer = false;

    let packets = probed.visit_decoded(cancelled, &mut |decoded| {
        // Float sources carry no meaningful integer bit depth.
        let is_int = !matches!(&decoded, AudioBufferRef::F32(_) | AudioBufferRef::F64(_));
        if is_int && declared_bits.is_some() && int_shift.is_none() {
            return Err(AnalysisError::Decode("invalid integer sample width".into()));
        }

        // Reconstruct native integers for the whole packet, once, into
        // a buffer reused across packets rather than a fresh Vec each
        // time (this runs per packet for the length of the file).
        int_packet.clear();
        if let (true, Some(shift)) = (is_int && selection.bit_depth(), int_shift) {
            int_packet.extend(int_buf.fill(decoded.clone()).iter().map(|&s| s >> shift));
        }
        let f32_samples = buf.fill(decoded);
        if !is_int {
            validate_pcm_samples(f32_samples)?;
        }
        saw_integer |= is_int;

        let mut int_frames = int_packet.chunks_exact(channels);
        for frame in f32_samples.chunks_exact(channels) {
            analyzer.push_frame(frame, int_frames.next());
        }
        Ok(())
    })?;

    let frame_count = packets.frames;

    // A corrupt or truncated tail may hold the only non-zero low bit.
    // Integer formats have exact frame counts; lossy duration hints may
    // include encoder padding, so those remain presentation metadata.
    validate_decoded_frames(
        frame_count,
        saw_integer.then_some(declared_frames).flatten(),
    )?;

    // Prefer the container's declared length; fall back to what we counted
    // when it doesn't declare one (common for streamed/edited files).
    let duration_secs = if matches!(
        probed.params.codec,
        symphonia::core::codecs::CODEC_TYPE_OPUS
            | symphonia::core::codecs::CODEC_TYPE_ALAC
            | symphonia::core::codecs::CODEC_TYPE_AAC
    ) {
        // Opus/AAC exclude priming; ALAC media ticks can differ from PCM frames.
        frame_count as f64 / sample_rate as f64
    } else if declared_duration > 0.0 {
        declared_duration
    } else {
        frame_count as f64 / sample_rate as f64
    };

    Ok((
        DecodeOutcome {
            format: format_label(path, codec.as_deref()),
            codec,
            sample_rate,
            channels,
            declared_bits,
            duration_secs,
            analyzer,
        },
        packets,
    ))
}

#[cfg(test)]
#[path = "../../tests/unit/decode/stream.rs"]
mod tests;
