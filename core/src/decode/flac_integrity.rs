//! Integrity-only admission uses the same original-integer validator as playback.
//! Keeping this adapter in the analysis crate gives hosts one API without copying
//! MD5 framing, precision handling or decoder/finalization policy into their CLI.
use super::{AnalysisError, FlacMd5Status};
use aede_audio::integer::{FlacDecoder, FlacMd5Status as DecoderStatus};
use std::path::Path;

pub(super) fn signature(path: &Path) -> Result<FlacMd5Status, AnalysisError> {
    let decoder = FlacDecoder::<f32>::open(path)
        .map_err(|error| AnalysisError::Decode(error.to_string()))?
        .ok_or_else(|| AnalysisError::Decode("not a supported FLAC stream".into()))?;
    Ok(if decoder.md5_status() == DecoderStatus::NoSignature {
        FlacMd5Status::NoSignature
    } else {
        FlacMd5Status::Present
    })
}

pub(super) fn verify(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<FlacMd5Status, AnalysisError> {
    let error = |error: aede_audio::integer::Error| AnalysisError::Decode(error.to_string());
    let mut decoder = FlacDecoder::<f32>::open(path)
        .map_err(error)?
        .ok_or_else(|| AnalysisError::Decode("not a supported FLAC stream".into()))?;
    loop {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        match decoder.next_chunk() {
            Ok(Some(_)) => {}
            Ok(None) => break,
            Err(_) if decoder.md5_status() == DecoderStatus::Mismatch => {
                return Ok(FlacMd5Status::Mismatch);
            }
            Err(failure) => return Err(error(failure)),
        }
    }
    match decoder.md5_status() {
        DecoderStatus::Verified => Ok(FlacMd5Status::Match),
        DecoderStatus::NoSignature => Ok(FlacMd5Status::NoSignature),
        DecoderStatus::Mismatch => Ok(FlacMd5Status::Mismatch),
        DecoderStatus::Pending => Err(AnalysisError::Decode(
            "FLAC MD5 verification did not complete".into(),
        )),
    }
}
