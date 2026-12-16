//! Album evidence uses the shared listening-PCM meter, never averages of track LUFS.
use crate::{AnalysisSelection, FileAnalysis};
use aede_audio::loudness::ProgrammeCache;
use std::{
    collections::BTreeMap,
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
    file.error.is_none()
        && !matches!(file.flac_md5, Some(crate::FlacMd5Status::Mismatch))
        && AnalysisSelection::from_names(["loudness"])
            .is_ok_and(|selection| file.covers_selection(selection))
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

/// Historical display only; source freshness is checked by Aède's shared report admission.
pub(crate) fn integrated_by_source(
    files: &[FileAnalysis],
) -> std::collections::HashMap<std::path::PathBuf, f64> {
    let mut values = std::collections::HashMap::new();
    for proof in files.iter().filter_map(|f| f.album_loudness.as_ref()) {
        let Some(lufs) = proof["measurement"]["integrated_lufs"].as_f64() else {
            continue;
        };
        let Some(members) = proof["files"].as_array() else {
            continue;
        };
        // Relocation aliases identify the current rows of an old measurement.
        // Another recording may now occupy one of the original measured paths.
        if proof["historical"].as_bool() != Some(true) {
            for member in members {
                if let Some(path) = member["path"].as_str() {
                    values.insert(path.into(), lufs);
                }
            }
        }
        if let Some(aliases) = proof["source_paths"].as_array() {
            for path in aliases.iter().filter_map(|v| v.as_str()) {
                values.insert(path.into(), lufs);
            }
        }
    }
    values
}
#[cfg(test)]
#[path = "../tests/unit/album_loudness.rs"]
mod tests;
