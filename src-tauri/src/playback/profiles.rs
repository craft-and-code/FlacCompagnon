//! Source evidence admission only; profile parsing and all gain/filter policy belong to Aède.
use aede_audio::playback::{Normalization, PlaybackProfile, SourceGain, SourceLevels};
use serde::Deserialize;
use std::{path::Path, time::UNIX_EPOCH};
/// Source-owner evidence captured for one preview, independently of the opaque DSP profile.
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PreviewAnalysis {
    /// Analyzed local source identity.
    pub path: String,
    /// File size observed during analysis.
    pub size_bytes: u64,
    /// Modification time observed during analysis.
    pub modified_unix: Option<i64>,
    /// Reported container, for decoder-provenance admission.
    pub format: String,
    /// Reported codec, independently of its container.
    pub codec: Option<String>,
    /// Declared channel count, for affected legacy-decoder admission.
    pub channels: usize,
    /// Declared source depth, for decoder-provenance admission.
    pub bits_per_sample: Option<u32>,
    /// Measurement decoder generation.
    pub decoder_provenance: Option<String>,
    /// Requested measurements; absent means a complete legacy report.
    pub analyses_run: Option<Vec<String>>,
    /// Integrated track loudness before processing.
    pub track_lufs: Option<f32>,
    /// Linear source true peak before processing.
    pub peak: Option<f32>,
}
impl PreviewAnalysis {
    fn measured(&self, kind: flaccompagnon_core::selection::AnalysisKind) -> bool {
        self.analyses_run.as_ref().is_none_or(|names| {
            flaccompagnon_core::selection::AnalysisSelection::from_names(names)
                .is_ok_and(|selection| selection.enabled(kind))
        })
    }
    fn current(&self, path: &Path) -> bool {
        let Ok(meta) = std::fs::metadata(path) else {
            return false;
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|v| v.duration_since(UNIX_EPOCH).ok())
            .and_then(|v| i64::try_from(v.as_secs()).ok());
        path.to_str() == Some(self.path.as_str())
            && meta.is_file()
            && meta.len() == self.size_bytes
            && modified.is_some()
            && modified == self.modified_unix
            && flaccompagnon_core::provenance::decoder_is_current(
                &self.format,
                self.codec.as_deref(),
                self.channels,
                self.bits_per_sample,
                self.decoder_provenance.as_deref(),
            )
    }
}
/// Validate/canonicalize a whole profile; a missing document supplies shared neutral defaults.
pub fn profile_document(text: Option<&str>) -> Result<String, String> {
    let profile = text
        .map(PlaybackProfile::from_json)
        .transpose()?
        .unwrap_or_else(PlaybackProfile::neutral);
    profile.document().map(|value| value.to_string())
}
pub(super) struct PreparedProfile {
    pub profile: PlaybackProfile,
    pub source: SourceGain,
    pub programme: Option<std::sync::Arc<aede_audio::loudness::MeasuredProgramme>>,
}
pub(super) fn prepare(
    path: &Path,
    options: &super::options::OutputSettings,
    cache: &mut aede_audio::loudness::ProgrammeCache,
    current: impl Fn() -> Result<(), String>,
) -> Result<Option<PreparedProfile>, String> {
    // The typed integer engine has no DSP input. Preserve the user's dormant
    // PCM profile instead of erasing it when selecting original integer output.
    if options.mode == super::options::OutputMode::Integer {
        return Ok(None);
    }
    let Some(text) = &options.profile_json else {
        return Ok(None);
    };
    let profile = PlaybackProfile::from_json(text)?;
    if options.mode != super::options::OutputMode::Pcm {
        profile.require_original_bits()?;
        return Ok(Some(PreparedProfile {
            profile,
            source: SourceGain::Unprocessed {
                gain_db: 0.,
                peak: None,
            },
            programme: None,
        }));
    }
    if profile.normalize == Normalization::Album {
        if options.album_reports.len() > 4096 {
            return Err("Too many album reports.".into());
        }
        for report in &options.album_reports {
            if cache
                .import_report(
                    &options.album_programme,
                    report,
                    flaccompagnon_core::provenance::DECODER_PROVENANCE,
                    &current,
                )?
                .is_some()
            {
                break;
            }
        }
        let (source, programme) =
            cache.source_gain(&profile, path, &options.album_programme, &current)?;
        return Ok(Some(PreparedProfile {
            profile,
            source,
            programme: Some(programme),
        }));
    }
    let levels = if let Some(analysis) = &options.analysis {
        if !analysis.current(path) {
            if profile.normalize != Normalization::Off {
                return Err(
                    "Source analysis is stale; analyze this file again before normalized preview."
                        .into(),
                );
            }
            SourceLevels::default()
        } else {
            SourceLevels {
                track_lufs: analysis
                    .measured(flaccompagnon_core::selection::AnalysisKind::Loudness)
                    .then_some(analysis.track_lufs)
                    .flatten()
                    .map(f64::from),
                album_lufs: None,
                peak: analysis
                    .measured(flaccompagnon_core::selection::AnalysisKind::Clipping)
                    .then_some(analysis.peak)
                    .flatten()
                    .map(f64::from),
            }
        }
    } else {
        SourceLevels::default()
    };
    let source = profile.source_gain(levels)?;
    Ok(Some(PreparedProfile {
        profile,
        source,
        programme: None,
    }))
}
#[cfg(test)]
#[path = "../../tests/unit/playback/profiles.rs"]
mod tests;
