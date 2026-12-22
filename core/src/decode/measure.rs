//! Consistent bounded PCM visits shared by waveform and spectral measurements.
use super::pcm::PcmSink;
use crate::{AnalysisError, BasicInfo};
use std::{fs::Metadata, path::Path};

struct Source<'a> {
    path: &'a Path,
    selection: Option<crate::dsd::SacdSelection>,
    ffmpeg: Option<&'a str>,
    cancelled: &'a dyn Fn() -> bool,
}

impl Source<'_> {
    fn metadata(&self) -> Result<Metadata, AnalysisError> {
        if (self.cancelled)() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        let metadata = self.path.metadata()?;
        if !metadata.is_file() {
            return Err(AnalysisError::Decode(
                "audio source is not a regular file".into(),
            ));
        }
        Ok(metadata)
    }

    fn read(
        &self,
        reference_flac: bool,
        sink: &mut PcmSink<'_>,
    ) -> Result<(BasicInfo, u64), AnalysisError> {
        if let Some(selection) = self.selection {
            super::dsd_native::visit_selected(self.path, selection, sink, self.cancelled)
        } else if reference_flac {
            super::pcm::visit_reference_flac(self.path, sink, self.cancelled)
        } else {
            visit(self.path, self.ffmpeg, sink, self.cancelled)
        }
    }

    fn with_flac_fallback<T>(
        &self,
        mut read: impl FnMut(bool) -> Result<T, AnalysisError>,
    ) -> Result<(T, bool), AnalysisError> {
        // Claxon can reject valid FLAC features. Restart with the reference
        // decoder and discard anything collected by the failed attempt.
        match read(false) {
            Err(AnalysisError::Unsupported(_))
                if self.selection.is_none()
                    && super::detect_container(self.path) == Some("FLAC") =>
            {
                Ok((read(true)?, true))
            }
            result => Ok((result?, false)),
        }
    }
}

/// Measure the source in one complete pass when the initial decoder supports it.
pub(crate) fn once<T: Default>(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
    mut push: impl FnMut(&mut T, &[f32], usize) -> Result<(), AnalysisError>,
) -> Result<(T, BasicInfo), AnalysisError> {
    let source = Source {
        path,
        selection,
        ffmpeg,
        cancelled,
    };
    let before = source.metadata()?;
    let ((consumer, info), _) = source.with_flac_fallback(|reference_flac| {
        let mut consumer = T::default();
        let (info, _) = source.read(reference_flac, &mut |samples, channels| {
            push(&mut consumer, samples, channels)
        })?;
        Ok((consumer, info))
    })?;
    if !crate::hash::same_source(&before, &source.metadata()?) {
        return Err(AnalysisError::Decode(
            "audio source changed during measurement".into(),
        ));
    }
    Ok((consumer, info))
}

/// Supply the complete frame count before visiting the samples used by the consumer.
pub(crate) fn selected<T>(
    path: &Path,
    selection: Option<crate::dsd::SacdSelection>,
    ffmpeg: Option<&str>,
    cancelled: &dyn Fn() -> bool,
    create: impl FnOnce(&BasicInfo, u64) -> Result<T, AnalysisError>,
    mut push: impl FnMut(&mut T, &[f32]) -> Result<(), AnalysisError>,
) -> Result<(T, BasicInfo), AnalysisError> {
    let source = Source {
        path,
        selection,
        ffmpeg,
        cancelled,
    };
    let before = source.metadata()?;
    let ((info, frames), reference_flac) =
        source.with_flac_fallback(|reference| source.read(reference, &mut |_, _| Ok(())))?;
    let mut consumer = create(&info, frames)?;
    let (again, count) = source.read(reference_flac, &mut |samples, _| {
        push(&mut consumer, samples)
    })?;
    let after = source.metadata()?;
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

fn visit(
    path: &Path,
    ffmpeg: Option<&str>,
    sink: &mut PcmSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<(BasicInfo, u64), AnalysisError> {
    if crate::decode::has_dsd_signature(path) {
        let dsd = crate::dsd::parse(path)?;
        let rate = dsd.sample_rate / 8;
        let samples = &mut |block: &[f32]| sink(block, dsd.channels);
        let frames = if aede_audio::dsd::supports_pcm_profile(dsd.sample_rate, dsd.channels) {
            crate::decode::dsd_native::visit(path, dsd.channels, rate, samples, cancelled)?
        } else {
            let program = ffmpeg.ok_or_else(|| {
                AnalysisError::Decode(
                    "This DSD rate/layout still requires the optional external decoder".into(),
                )
            })?;
            crate::decode::dsd::visit_dsd_pcm(
                program,
                path,
                dsd.channels,
                rate,
                samples,
                cancelled,
            )?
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
        super::pcm::visit_pcm_with_channels(path, sink, cancelled)
    }
}
