//! Plan album reports and reuse successful measurements of unchanged files.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use crate::args::Args;
use flaccompagnon_core::{self as core, FileAnalysis};

type Group = (PathBuf, Vec<PathBuf>, Option<PathBuf>);

use core::album_loudness::album_folder;
use core::analysis::lossy::supports_bandwidth_check;

/// Anchor saved reports to the scan directory, regardless of where they are read later.
pub(crate) fn resolve_report_paths(args: &mut Args) -> Result<(), String> {
    let absolute = |path: &Path| {
        std::path::absolute(path).map_err(|error| format!("{}: {error}", path.display()))
    };
    for target in &mut args.targets {
        let path = absolute(Path::new(target))?;
        let path = if args.json_layout.is_some() {
            // Grouping and report placement depend on the directory name.
            // Resolve aliases before scanning, but keep a named track symlink.
            if path.is_dir() {
                path_key(&path)
            } else if let Some((parent, name)) = path.parent().zip(path.file_name()) {
                path_key(parent).join(name)
            } else {
                path
            }
        } else {
            path
        };
        *target = path.to_string_lossy().into_owned();
    }
    args.json = args.json.as_deref().map(absolute).transpose()?;
    Ok(())
}

pub(crate) fn groups(paths: &[PathBuf], args: &Args) -> Vec<Group> {
    if args.json_layout.is_none() {
        return vec![(
            PathBuf::from(core::display_root(&args.targets)),
            paths.to_vec(),
            args.json.clone(),
        )];
    }
    let mut albums: BTreeMap<PathBuf, Vec<PathBuf>> = BTreeMap::new();
    for path in paths {
        albums
            .entry(album_folder(path))
            .or_default()
            .push(path.clone());
    }
    albums
        .into_iter()
        .map(|(folder, paths)| {
            let stem = folder.file_name().unwrap_or_default().to_string_lossy();
            let parent = if args.json_layout.as_deref() == Some("artist") {
                folder.parent().unwrap_or(&folder)
            } else {
                &folder
            };
            let destination = parent.join(format!("{stem}.json"));
            (folder, paths, Some(destination))
        })
        .collect()
}

pub(crate) fn matches(file: &FileAnalysis, path: &Path) -> bool {
    if file.error.is_some() {
        return false;
    }
    let same = Path::new(&file.path) == path
        || std::fs::canonicalize(&file.path)
            .ok()
            .zip(std::fs::canonicalize(path).ok())
            .is_some_and(|(a, b)| a == b);
    let Ok(metadata) = path.metadata() else {
        return false;
    };
    same && core::matches_source_metadata(
        &metadata,
        file.size_bytes,
        file.modified_unix.zip(file.modified_subsec_nanos),
    )
}

pub(crate) fn matches_requested(file: &FileAnalysis, path: &Path, args: &Args) -> bool {
    let selection = args.selection();
    if !matches(file, path) || !file.decoder_is_current() || !file.covers_selection(selection) {
        return false;
    }
    if !core::provenance::depth_is_current(file.declared_bits, file.bit_depth_revision, selection)
        || !core::provenance::signal_is_current_with_spectrum(
            file.channels,
            file.signal_revision,
            selection,
            file.samples_per_channel,
            file.spectral_rolloff_85_hz,
        )
    {
        return false;
    }
    if selection.enabled(core::AnalysisKind::Spectrum)
        && supports_bandwidth_check(file.codec.as_deref())
        && !file.lossy_bandwidth_checked
        && file.lossy_bandwidth_hint.is_none()
    {
        return false;
    }
    let requires_md5 = args.verify_flac_md5
        && selection.enabled(core::AnalysisKind::FlacMd5)
        && (file.flac_md5.is_some()
            || file.codec.as_deref() == Some("FLAC")
            || file.format.eq_ignore_ascii_case("flac"));
    !requires_md5
        || matches!(
            file.flac_md5,
            Some(core::FlacMd5Status::Match | core::FlacMd5Status::NoSignature)
        )
}

pub(crate) fn cached(
    paths: &[PathBuf],
    destinations: &[&Path],
    args: &Args,
) -> Result<BTreeMap<PathBuf, FileAnalysis>, String> {
    if args.force {
        return Ok(BTreeMap::new());
    }
    let mut candidates = Vec::new();
    // A report may sit beside its album or one level above it in the artist folder.
    let mut visited = BTreeSet::new();
    for path in paths {
        let album = album_folder(path);
        for dir in [Some(album.as_path()), album.parent()]
            .into_iter()
            .flatten()
        {
            if !visited.insert(dir.to_path_buf()) {
                continue;
            }
            if let Ok(entries) = std::fs::read_dir(dir) {
                candidates.extend(
                    entries
                        .filter_map(Result::ok)
                        .map(|e| e.path())
                        .filter(|p| {
                            p.extension()
                                .is_some_and(|e| e.eq_ignore_ascii_case("json"))
                        }),
                );
            }
        }
    }
    candidates.extend(
        destinations
            .iter()
            .filter(|p| p.exists())
            .map(|p| p.to_path_buf()),
    );
    candidates.sort();
    candidates.dedup();
    // Prefer the newest snapshot when several reports cover the same file.
    candidates.sort_by_cached_key(|p| p.metadata().and_then(|m| m.modified()).ok());
    let requested: BTreeSet<_> = paths.iter().map(|path| path_key(path)).collect();
    let mut files = BTreeMap::new();
    for candidate in candidates {
        let report = core::report::read_json(&candidate);
        match report {
            Ok(report) => {
                for file in report.files {
                    let key = path_key(Path::new(&file.path));
                    if requested.contains(&key)
                        && matches_requested(&file, Path::new(&file.path), args)
                    {
                        files.insert(key, file);
                    }
                }
            }
            Err(error) if destinations.contains(&candidate.as_path()) => {
                return Err(format!(
                    "{}: {error}; use --force to replace it",
                    candidate.display()
                ))
            }
            Err(_) => {}
        }
    }
    Ok(files)
}

// Reusing every measurement does not imply that the export is unchanged:
// the requested files, their order or the report root may have changed.
pub(crate) fn snapshot_changed(dest: &Path, report: &core::FolderReport) -> Result<bool, String> {
    if !dest.exists() {
        return Ok(true);
    }
    let existing = core::report::read_json(dest)?;
    let old = core::report::build_json(&existing).map_err(|error| error.to_string())?;
    let new = core::report::build_json(report).map_err(|error| error.to_string())?;
    Ok(old != new)
}

// Canonical keys let relative CLI targets reuse reports containing absolute paths.
pub(crate) fn path_key(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

#[cfg(test)]
#[path = "../tests/unit/reports.rs"]
mod tests;
