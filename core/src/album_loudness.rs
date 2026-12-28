//! Album evidence uses the shared listening-PCM meter, never averages of track LUFS.
use crate::{AnalysisKind, AnalysisSelection, FileAnalysis, FlacMd5Status};
use aede_audio::loudness::ProgrammeCache;
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
};
/// Album report grouping: numbered CD/Disc/Disk folders share their parent.
pub fn album_folder(path: &Path) -> PathBuf {
    let folder = path.parent().unwrap_or(Path::new("."));
    let name = folder
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let disc = ["cd", "disc", "disk"].iter().any(|prefix| {
        name.strip_prefix(prefix).is_some_and(|rest| {
            let rest = rest.trim_start_matches([' ', '-', '_']);
            !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit())
        })
    });
    if disc {
        folder.parent().unwrap_or(folder).to_path_buf()
    } else {
        folder.to_path_buf()
    }
}
/// Attach one complete proof to each album's first row; the proof identifies all ordered members.
/// Explicit loudness omissions and failed files never manufacture a partial album measurement.
/// A second progressive pass is needed to retain programme gates across track boundaries.
pub fn analyze(files: &mut [FileAnalysis], cancelled: &dyn Fn() -> bool) -> Result<(), String> {
    let mut groups: BTreeMap<PathBuf, Vec<usize>> = BTreeMap::new();
    for (index, file) in files.iter().enumerate() {
        groups
            .entry(album_folder(Path::new(&file.path)))
            .or_default()
            .push(index);
    }
    for indices in groups.values() {
        check_cancelled(cancelled)?;
        let proof = if indices.iter().all(|&i| can_measure(&files[i])) {
            let paths = indices
                .iter()
                .map(|&i| PathBuf::from(&files[i].path))
                .collect::<Vec<_>>();
            let existing = indices
                .iter()
                .filter_map(|&i| files[i].album_loudness.as_ref());
            Some(measure(&paths, existing, cancelled)?)
        } else {
            None
        };
        for &i in indices {
            files[i].album_loudness = None;
        }
        if let Some(&first) = indices.first() {
            files[first].album_loudness = proof;
        }
    }
    Ok(())
}
/// Whether a completed track result can contribute to album evidence.
pub fn can_measure(file: &FileAnalysis) -> bool {
    check_track(
        file.error.is_some(),
        file.flac_md5.as_ref(),
        file.analyses_run.as_deref(),
    )
    .is_ok()
}

/// Check the same track evidence in full reports and the desktop's compact listing.
pub fn check_track(
    analysis_failed: bool,
    signature: Option<&FlacMd5Status>,
    checks: Option<&[String]>,
) -> Result<(), &'static str> {
    if analysis_failed {
        return Err("Track analysis failed. Check the file error in the results table.");
    }
    if matches!(signature, Some(FlacMd5Status::Mismatch)) {
        return Err("FLAC MD5 mismatch. Check the integrity of the source file.");
    }
    if let Some(names) = checks {
        if !AnalysisSelection::from_names(names).is_ok_and(|s| s.enabled(AnalysisKind::Loudness)) {
            return Err("Enable Loudness in Settings and analyze this track again.");
        }
    }
    Ok(())
}

/// Measure an ordered album programme, checking the freshness of any supplied evidence.
/// Decoding failures become incomplete evidence. Cancellation returns an error.
pub fn measure<'a>(
    paths: &[PathBuf],
    existing: impl IntoIterator<Item = &'a serde_json::Value>,
    cancelled: &dyn Fn() -> bool,
) -> Result<serde_json::Value, String> {
    let current = || check_cancelled(cancelled);
    current()?;
    let mut cache = ProgrammeCache::default();
    let result = (|| {
        for value in existing {
            if let Some(result) =
                cache.import_report(paths, value, crate::provenance::DECODER_PROVENANCE, current)?
            {
                return result.report(crate::provenance::DECODER_PROVENANCE, current);
            }
        }
        cache
            .measure(paths, current)?
            .report(crate::provenance::DECODER_PROVENANCE, current)
    })();
    current()?;
    Ok(match result {
        Ok(value) => value,
        Err(error) => serde_json::json!({"version":1,"complete":false,"error":error}),
    })
}

fn check_cancelled(cancelled: &dyn Fn() -> bool) -> Result<(), String> {
    if cancelled() {
        Err("cancelled".into())
    } else {
        Ok(())
    }
}

/// Use the report's row paths; older reports only have canonical member paths.
fn display_paths(proof: &serde_json::Value) -> Option<Vec<&str>> {
    let members = proof["files"].as_array()?;
    let paths = match proof.get("source_paths") {
        Some(aliases) => aliases
            .as_array()?
            .iter()
            .map(serde_json::Value::as_str)
            .collect::<Option<Vec<_>>>()?,
        None => members
            .iter()
            .map(|member| member["path"].as_str())
            .collect::<Option<Vec<_>>>()?,
    };
    (!paths.is_empty() && paths.len() == members.len() && paths.iter().all(|path| !path.is_empty()))
        .then_some(paths)
}

/// Historical display only; source freshness is checked by Aède's shared report admission.
pub(crate) fn integrated_by_source(files: &[FileAnalysis]) -> HashMap<PathBuf, f64> {
    let mut values = HashMap::new();
    for proof in files.iter().filter_map(|f| f.album_loudness.as_ref()) {
        if proof.get("error").is_some() || proof["complete"].as_bool() == Some(false) {
            continue;
        }
        let Some(lufs) = proof["measurement"]["integrated_lufs"].as_f64() else {
            continue;
        };
        let Some(paths) = display_paths(proof) else {
            continue;
        };
        let historical = proof["historical"].as_bool() == Some(true);
        for path in paths {
            if historical {
                values.entry(path.into()).or_insert(lufs);
            } else {
                values.insert(path.into(), lufs);
            }
        }
    }
    values
}
#[cfg(test)]
#[path = "../tests/unit/album_loudness.rs"]
mod tests;
