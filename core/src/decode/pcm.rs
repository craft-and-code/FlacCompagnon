//! Strict packet visitation shared by spectrograms and complete FLAC decoding.

use super::probe::{probe, validate_pcm_samples, InterleavedBuf};
use super::{flac, validate_decoded_frames, BasicInfo};
use crate::AnalysisError;
use std::path::Path;

pub(super) type PcmSink<'a> = dyn FnMut(&[f32], usize) -> Result<(), AnalysisError> + 'a;

/// Visit native-rate PCM packets without retaining the complete file.
/// Native FLAC uses its strict claxon path; other formats use the analysis decoder.
/// The returned length counts complete decoded frames, not a duration hint.
pub fn visit_pcm(
    path: &Path,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    visit_pcm_with_channels(path, &mut |samples, _| sink(samples), cancelled)
}

pub(super) fn visit_pcm_with_channels(
    path: &Path,
    sink: &mut PcmSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    if let Some(result) = super::additional::visit_pcm(path, sink, cancelled)? {
        return Ok(result);
    }
    let container = super::detect_container(path);
    if container == Some("FLAC") {
        let mut reader = flac::open_flac(path)?;
        let stream = reader.streaminfo();
        let info = BasicInfo {
            sample_rate: stream.sample_rate,
            channels: stream.channels as usize,
            bits: Some(stream.bits_per_sample),
            format: "FLAC".into(),
        };
        let frames = visit_flac_reader(
            &mut reader,
            &mut |samples| sink(samples, info.channels),
            cancelled,
        )?;
        return Ok((info, frames));
    }
    let mut source = probe(path, true)?;
    let info = BasicInfo {
        sample_rate: source.sample_rate()?,
        channels: source.channels()?,
        bits: source.params.bits_per_sample,
        format: match container {
            Some(name) if super::container::ext_canonical(path) != Some(name) => name.into(),
            _ => super::container::format_label(
                path,
                super::container::codec_label(source.params.codec),
            ),
        },
    };
    let declared = aede_audio::decode::declared_pcm_frames(&source.params)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?;
    let mut integer = false;
    let mut buffer = InterleavedBuf::<f32>::default();
    let packets = source.visit_decoded(cancelled, &mut |decoded| {
        integer |= !matches!(
            &decoded,
            symphonia::core::audio::AudioBufferRef::F32(_)
                | symphonia::core::audio::AudioBufferRef::F64(_)
        );
        let samples = buffer.fill(decoded);
        validate_pcm_samples(samples)?;
        sink(samples, info.channels)
    })?;
    validate_decoded_frames(packets.frames, integer.then_some(declared).flatten())?;
    Ok((info, packets.frames))
}

pub(super) fn visit_reference_flac(
    path: &Path,
    sink: &mut PcmSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    let stream = flac::open_flac(path)?.streaminfo();
    let decode_error = |error: aede_audio::integer::Error| AnalysisError::Decode(error.to_string());
    let mut decoder = aede_audio::integer::FlacDecoder::<f32>::open(path)
        .map_err(decode_error)?
        .ok_or_else(|| AnalysisError::Decode("not a supported FLAC stream".into()))?;
    loop {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        let Some(samples) = decoder.next_chunk().map_err(decode_error)? else {
            break;
        };
        sink(&samples, stream.channels as usize)?;
    }
    let frames = decoder.integrity().decoded_frames;
    validate_decoded_frames(frames, stream.samples)?;
    Ok((
        BasicInfo {
            sample_rate: stream.sample_rate,
            channels: stream.channels as usize,
            bits: Some(stream.bits_per_sample),
            format: "FLAC".into(),
        },
        frames,
    ))
}

pub(super) fn visit_flac_reader(
    reader: &mut claxon::FlacReader<std::fs::File>,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<u64, AnalysisError> {
    let info = reader.streaminfo();
    let channels = info.channels as usize;
    let scale = 1.0f32 / (1u64 << (info.bits_per_sample - 1)) as f32;
    let mut blocks = reader.blocks();
    let mut buffer = Vec::new();
    let mut samples = Vec::new();
    let mut frames = 0_u64;
    loop {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        let block = match blocks.read_next_or_eof(buffer) {
            Ok(Some(block)) => block,
            Ok(None) => break,
            Err(claxon::Error::Unsupported(feature)) => {
                return Err(AnalysisError::Unsupported(format!("FLAC: {feature}")));
            }
            Err(error) => return Err(AnalysisError::Decode(format!("flac decode error: {error}"))),
        };
        flac::validate_block_channels(&block, channels)?;
        samples.clear();
        for time in 0..block.duration() as usize {
            for channel in 0..channels {
                samples.push(flac::block_sample(&block, channel, time)? as f32 * scale);
            }
        }
        sink(&samples)?;
        frames = frames
            .checked_add(u64::from(block.duration()))
            .ok_or_else(|| AnalysisError::Decode("audio frame count overflow".into()))?;
        buffer = block.into_buffer();
    }
    validate_decoded_frames(frames, info.samples)?;
    Ok(frames)
}
