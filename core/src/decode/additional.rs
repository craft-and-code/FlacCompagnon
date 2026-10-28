//! PCM visits and applicable signal analysis over the shared native readers.
use super::BasicInfo;
use crate::AnalysisError;
use std::path::Path;
fn basic(info: aede_audio::native::Info) -> BasicInfo {
    BasicInfo {
        sample_rate: info.sample_rate,
        channels: info.channels,
        bits: info.bits,
        format: info.kind.label().into(),
    }
}
pub(super) fn probe_info(path: &Path) -> Result<Option<BasicInfo>, AnalysisError> {
    Ok(aede_audio::native::Decoder::open(path)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?
        .map(|source| basic(source.info())))
}
pub(super) fn visit_pcm(
    path: &Path,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<(BasicInfo, u64)>, AnalysisError> {
    let Some(source) = aede_audio::native::Decoder::open(path)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?
    else {
        return Ok(None);
    };
    visit_source(source, sink, cancelled).map(Some)
}

fn visit_source(
    mut source: aede_audio::native::Decoder,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    let info = basic(source.info());
    let mut frames = 0u64;
    while let Some(samples) = source
        .next_chunk_admitted(|| {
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
        sink(&samples)?;
    }
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    super::validate_decoded_frames(frames, source.info().frames)?;
    Ok((info, frames))
}

/// Consume one retained source; never recreate integer samples from f32.
pub(crate) fn analyze(
    source: aede_audio::native::Decoder,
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
        source,
        &mut |samples| {
            for frame in samples.chunks_exact(native.channels) {
                analyzer.push_frame(frame, None);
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
