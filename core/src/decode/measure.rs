//! Consistent bounded PCM visits shared by waveform and spectral measurements.
use crate::{AnalysisError, BasicInfo};
use std::path::Path;
/// The same consistency policy for an explicitly selected SACD track.
pub(crate) fn selected<T>(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
    create: impl FnOnce(&BasicInfo, u64) -> Result<T, AnalysisError>,
    mut push: impl FnMut(&mut T, &[f32]) -> Result<(), AnalysisError>,
) -> Result<(T, BasicInfo), AnalysisError> {
    let read = |reference_flac, sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>| {
        if let Some(selection) = selection {
            super::dsd_native::visit_selected(path, selection, sink, cancelled)
        } else if reference_flac {
            super::pcm::visit_reference_flac(path, sink, cancelled)
        } else {
            visit(path, ffmpeg, sink, cancelled)
        }
    };
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    let before = std::fs::metadata(path)?;
    if !before.is_file() {
        return Err(AnalysisError::Decode(
            "audio source is not a regular file".into(),
        ));
    }
    // A FLAC frame can inherit its bit depth from STREAMINFO. If Claxon
    // encounters a feature it cannot decode, retry while the samples are still
    // being discarded. Both successful passes must then use the same decoder.
    let mut reference_flac = false;
    let (info, frames) = match read(false, &mut |_| Ok(())) {
        Err(AnalysisError::Unsupported(_))
            if selection.is_none() && super::detect_container(path) == Some("FLAC") =>
        {
            reference_flac = true;
            read(true, &mut |_| Ok(()))?
        }
        result => result?,
    };
    let mut consumer = create(&info, frames)?;
    let (again, count) = read(reference_flac, &mut |samples| push(&mut consumer, samples))?;
    let after = std::fs::metadata(path)?;
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    if count != frames
        || again.sample_rate != info.sample_rate
        || again.channels != info.channels
        || before.len() != after.len()
        || before.modified().ok() != after.modified().ok()
    {
        return Err(AnalysisError::Decode(
            "audio source changed during measurement".into(),
        ));
    }
    Ok((consumer, info))
}

pub(crate) fn visit(
    path: &Path,
    ffmpeg: Option<&str>,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    if crate::decode::has_dsd_signature(path) {
        let dsd = crate::dsd::parse(path)?;
        let rate = dsd.sample_rate / 8;
        let frames = if aede_audio::dsd::supports_pcm_profile(dsd.sample_rate, dsd.channels) {
            crate::decode::dsd_native::visit(path, dsd.channels, rate, sink, cancelled)?
        } else {
            let program = ffmpeg.ok_or_else(|| {
                AnalysisError::Decode(
                    "This DSD rate/layout still requires the optional external decoder".into(),
                )
            })?;
            crate::decode::dsd::visit_dsd_pcm(program, path, dsd.channels, rate, sink, cancelled)?
        };
        Ok((
            BasicInfo {
                sample_rate: rate,
                channels: dsd.channels,
                bits: None,
                format: format!("{} (decoded PCM)", dsd.label()),
            },
            frames,
        ))
    } else {
        crate::decode::visit_pcm(path, sink, cancelled)
    }
}
