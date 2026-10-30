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
    let current = || {
        if cancelled() {
            Err("cancelled".into())
        } else {
            Ok(())
        }
    };
    let loudness = AnalysisSelection::from_names(["loudness"])?;
    let mut cache = ProgrammeCache::default();
    for indices in groups.values() {
        current()?;
        if indices.iter().any(|&i| {
            files[i].error.is_some()
                || matches!(files[i].flac_md5, Some(crate::FlacMd5Status::Mismatch))
                || !files[i].covers_selection(loudness)
        }) {
            for &i in indices {
                files[i].album_loudness = None;
            }
            continue;
        }
        let paths = indices
            .iter()
            .map(|&i| std::path::PathBuf::from(&files[i].path))
            .collect::<Vec<_>>();
        let result = (|| {
            for &i in indices {
                if let Some(value) = &files[i].album_loudness {
                    if let Some(result) = cache.import_report(
                        &paths,
                        value,
                        crate::provenance::DECODER_PROVENANCE,
                        current,
                    )? {
                        return result.report(crate::provenance::DECODER_PROVENANCE, current);
                    }
                }
            }
            cache
                .measure(&paths, current)?
                .report(crate::provenance::DECODER_PROVENANCE, current)
        })();
        current()?;
        for &i in indices {
            files[i].album_loudness = None;
        }
        if let Some(&first) = indices.first() {
            files[first].album_loudness = Some(match result {
                Ok(value) => value,
                Err(error) => serde_json::json!({"version":1,"complete":false,"error":error}),
            });
        }
    }
    Ok(())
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
        for member in members {
            if let Some(path) = member["path"].as_str() {
                values.insert(path.into(), lufs);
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
