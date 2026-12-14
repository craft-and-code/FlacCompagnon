//! The PCM pipeline between a decoder and an encoder: reading a source into
//! samples, resampling them, and quantizing them to integers.
//!
//! Split out of [`super`] rather than left beside the batch-planning code it
//! has nothing to do with — this is the whole of the conversion path that
//! touches sample values themselves, and none of it is specific to one
//! output format ([`super::opus`]/[`super::mp3`] resample, all four
//! quantize, every one of them decodes first). The two helpers stay
//! re-exported from [`super`] so the encoders keep calling
//! `super::f32_to_ints` / `super::resample_pcm`.

use std::path::Path;

use super::ConvertError;
use crate::decode;

/// [`decode::decode_to_pcm`], but polling `is_cancelled` between packets.
/// Deliberately not a flag added to `decode_to_pcm` itself: that one is also
/// the playback engine's path, where there is nothing to cancel, and it would
/// pay for a callback it never uses on every file the app plays.
pub(super) fn decode_cancellable(
    src: &Path,
    is_cancelled: &dyn Fn() -> bool,
) -> Result<decode::PcmAudio, ConvertError> {
    let name = || src.display().to_string();
    let mut decoder = decode::PcmStreamDecoder::open(src)
        .map_err(|e| ConvertError::Decode(name(), e.to_string()))?;
    let sample_rate = decoder.sample_rate;
    let channels = decoder.channels;

    let mut samples: Vec<f32> = Vec::new();
    loop {
        if is_cancelled() {
            return Err(ConvertError::Cancelled(name()));
        }
        let chunk = decoder
            .next_chunk()
            .map_err(|e| ConvertError::Decode(name(), e.to_string()))?;
        match chunk {
            Some(chunk) => samples.extend_from_slice(&chunk),
            None => break,
        }
    }

    if samples.is_empty() {
        return Err(ConvertError::Decode(
            name(),
            "no audio data decoded".to_string(),
        ));
    }
    Ok(decode::PcmAudio {
        samples,
        sample_rate,
        channels,
    })
}

/// Adapt an explicit file conversion with Aède's existing bandlimited converter.
/// Supported conversion rates are 8–384 kHz; other profiles fail explicitly.
/// The helper assembles the requested output, while the shared filter processes
/// bounded blocks without normalization, volume or another DSP implementation.
pub(crate) fn resample_pcm(
    samples: &[f32],
    channels: usize,
    from_hz: u32,
    to_hz: u32,
) -> Result<Vec<f32>, String> {
    use aede_audio::dsp::{PcmFormat, RateConverter};
    let channels_u16 = u16::try_from(channels).map_err(|_| "invalid resampling channel count")?;
    let format = PcmFormat::new(from_hz, channels_u16).map_err(|e| e.to_string())?;
    if !samples.len().is_multiple_of(channels) || samples.iter().any(|n| !n.is_finite()) {
        return Err("resampling requires finite complete PCM frames".into());
    }
    if from_hz == to_hz {
        return Ok(samples.to_vec());
    }
    let mut converter = RateConverter::new(format, to_hz).map_err(|e| e.to_string())?;
    let block_samples = 1024 * channels;
    let mut input = Vec::with_capacity(block_samples);
    let mut output = Vec::new();
    let mut append = |converted: &[f64]| -> Result<(), String> {
        for &sample in converted {
            let sample = sample as f32;
            if !sample.is_finite() {
                return Err("resampled PCM exceeds the finite f32 output range".into());
            }
            output.push(sample);
        }
        Ok(())
    };
    for block in samples.chunks(block_samples) {
        input.clear();
        input.extend(block.iter().copied().map(f64::from));
        append(converter.push(&input, false).map_err(|e| e.to_string())?)?;
    }
    append(converter.push(&[], true).map_err(|e| e.to_string())?)?;
    Ok(output)
}

/// Converts normalized `[-1.0, 1.0]` samples to signed integers at
/// `bit_depth`, clamped to that depth's representable range — the reverse of
/// the reconstruction `decode::stream` does for analysis (see its
/// `int_scale` comment there).
pub(crate) fn f32_to_ints(samples: &[f32], bit_depth: u32) -> Vec<i32> {
    quantized_samples(samples, bit_depth).collect()
}

/// Quantize while iterating, so streaming writers need no second sample buffer.
pub(super) fn quantized_samples(samples: &[f32], bit_depth: u32) -> impl Iterator<Item = i32> + '_ {
    let scale = 2f32.powi(bit_depth as i32 - 1);
    let max = scale - 1.0;
    let min = -scale;
    samples
        .iter()
        .map(move |&s| (s * scale).round().clamp(min, max) as i32)
}

#[cfg(test)]
#[path = "../../tests/unit/convert/pcm.rs"]
mod tests;
