//! Thin PCM/spectral adapter to the shared additional-codec readers.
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
    let Some(mut source) = aede_audio::native::Decoder::open(path)
        .map_err(|e| AnalysisError::Decode(e.to_string()))?
    else {
        return Ok(None);
    };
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
    Ok(Some((info, frames)))
}

#[cfg(test)]
#[path = "../../tests/unit/decode/additional.rs"]
mod tests;
