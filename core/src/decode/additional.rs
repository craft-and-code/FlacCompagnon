//! PCM visits and applicable signal analysis over the shared native readers.
use super::{pcm::PcmSink, BasicInfo};
use crate::AnalysisError;
use aede_audio::native::{Decoder, Info, Kind};
use std::path::Path;

fn basic(info: Info) -> BasicInfo {
    BasicInfo {
        sample_rate: info.sample_rate,
        channels: info.channels,
        bits: info.bits,
        format: info.kind.label().into(),
    }
}
pub(super) fn probe_info(path: &Path) -> Result<Option<BasicInfo>, AnalysisError> {
    Ok(Decoder::open(path)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?
        .map(|source| basic(source.info())))
}
pub(super) fn visit_pcm(
    path: &Path,
    sink: &mut PcmSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<(BasicInfo, u64)>, AnalysisError> {
    let Some(source) = Decoder::open(path).map_err(|e| AnalysisError::Decode(e.to_string()))?
    else {
        return Ok(None);
    };
    let channels = source.info().channels;
    visit_source(
        path,
        source,
        false,
        |samples, _| sink(samples, channels),
        cancelled,
    )
    .map(Some)
}

// Aède divides each integer by 2^(bits-1) in f64. That operation and its
// inverse are exact for all 32 PCM bits. Reject fractional or out-of-range
// codes before Rust's float-to-integer cast can round or saturate them.
fn integer_sample(sample: f64, scale: f64) -> Result<i32, AnalysisError> {
    let value = sample * scale;
    let code = value as i32;
    if f64::from(code) != value || !(-scale..scale).contains(&value) {
        return Err(AnalysisError::Decode("invalid native integer PCM".into()));
    }
    Ok(code)
}

fn visit_source(
    path: &Path,
    mut source: Decoder,
    measure_depth: bool,
    mut sink: impl FnMut(&[f32], Option<&[i32]>) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    let native = source.info();
    let info = basic(native);
    let scale = info
        .bits
        .filter(|_| measure_depth)
        .map(|bits| 2.0_f64.powi(bits as i32 - 1));
    let correction = match (native.kind, info.bits) {
        (Kind::WavPack, Some(bits)) => super::wavpack::normalization(path, bits, cancelled)?,
        _ => 1.0,
    };
    let mut signal = Vec::new();
    let mut integers = Vec::new();
    let mut frames = 0u64;
    while let Some(samples) = source
        .next_chunk_f64_admitted(|| {
            if cancelled() {
                Err(aede_audio::decode::DecodeError("cancelled".into()))
            } else {
                Ok(())
            }
        })
        .map_err(|e| AnalysisError::Decode(e.to_string()))?
    {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        frames = frames
            .checked_add((samples.len() / info.channels) as u64)
            .ok_or_else(|| AnalysisError::Decode("PCM frame count overflow".into()))?;
        signal.clear();
        integers.clear();
        for sample in samples {
            let normalized = sample * correction;
            if let Some(scale) = scale {
                integers.push(integer_sample(normalized, scale)?);
            }
            signal.push(normalized as f32);
        }
        sink(&signal, scale.map(|_| integers.as_slice()))?;
    }
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    super::validate_decoded_frames(frames, native.frames)?;
    Ok((info, frames))
}

/// Consume one retained source; never recreate integer samples from f32.
pub(crate) fn analyze(
    path: &Path,
    source: Decoder,
    selection: crate::AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<super::DecodeOutcome, AnalysisError> {
    let native = source.info();
    let mut analyzer = crate::analysis::analyzer::StreamAnalyzer::new_selected(
        native.channels,
        native.sample_rate,
        selection,
    );
    let (info, frames) = visit_source(
        path,
        source,
        selection.bit_depth(),
        |samples, integers| {
            let mut codes = integers.unwrap_or_default().chunks_exact(native.channels);
            for frame in samples.chunks_exact(native.channels) {
                analyzer.push_frame(frame, codes.next());
            }
            Ok(())
        },
        cancelled,
    )?;
    Ok(super::DecodeOutcome {
        format: info.format,
        codec: Some(native.kind.label().into()),
        sample_rate: info.sample_rate,
        channels: info.channels,
        declared_bits: info.bits,
        duration_secs: frames as f64 / f64::from(info.sample_rate),
        analyzer,
    })
}

#[cfg(test)]
#[path = "../../tests/unit/decode/additional.rs"]
mod tests;
