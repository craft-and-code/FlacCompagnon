//! Shared native wideband DSD input, independent of device DSP and FFmpeg.
use super::DecodeOutcome;
use crate::{analysis::analyzer::StreamAnalyzer, AnalysisError};
use std::path::Path;

/// Visit complete wideband frames using the common decoder, never the listening filter.
/// Admission is checked between reads/filter steps and before each sink publication.
pub fn visit(
    path: &Path,
    channels: usize,
    decoded_rate: u32,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<u64, AnalysisError> {
    let admit = || {
        if cancelled() {
            Err(aede_audio::dsd::DsdError("cancelled".into()))
        } else {
            Ok(())
        }
    };
    admit().map_err(convert)?;
    let mut decoder = aede_audio::dsd::Decoder::open(path, aede_audio::dsd::Profile::Measurement)
        .map_err(convert)?;
    if decoder.info().channels != channels || decoder.sample_rate() != decoded_rate {
        return Err(AnalysisError::Decode(
            "DSD properties changed before native decoding".into(),
        ));
    }
    let mut frames = 0u64;
    while let Some(samples) = decoder.next_chunk(admit).map_err(convert)? {
        admit().map_err(convert)?;
        sink(&samples)?;
        frames = frames
            .checked_add((samples.len() / channels) as u64)
            .ok_or_else(|| AnalysisError::Decode("DSD frame count overflow".into()))?;
    }
    if frames == 0 {
        return Err(AnalysisError::Decode("DSD contains no audio".into()));
    }
    Ok(frames)
}
fn convert(error: aede_audio::dsd::DsdError) -> AnalysisError {
    AnalysisError::Decode(error.to_string())
}
pub(crate) fn decode_and_analyze_dsd_selected(
    path: &Path,
    channels: usize,
    decoded_rate: u32,
    selection: crate::AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<DecodeOutcome, AnalysisError> {
    let mut analyzer = StreamAnalyzer::new_selected(channels, decoded_rate, selection);
    let frames = visit(
        path,
        channels,
        decoded_rate,
        &mut |samples| {
            for frame in samples.chunks_exact(channels) {
                analyzer.push_frame(frame, None);
            }
            Ok(())
        },
        cancelled,
    )?;
    Ok(DecodeOutcome {
        format: "DSD".into(),
        codec: None,
        sample_rate: decoded_rate,
        channels,
        declared_bits: None,
        duration_secs: frames as f64 / f64::from(decoded_rate),
        analyzer,
    })
}
