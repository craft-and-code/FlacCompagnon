//! Where the output goes: one destination per converted file, and the
//! non-audio files that travelled with them.
//!
//! Split out of [`super`] because it answers a different question from the
//! rest of that module. The encoders decide *how* a file is written; this
//! decides *where*, and it is the part users notice when it is wrong — a
//! flattened album is immediately visible, a slightly different LPC order is
//! not.
//!
//! ## Why the base folder is remembered, not computed
//!
//! An earlier version derived one shared root from the file list, as the
//! deepest common ancestor of every source's parent. That is subtly not what
//! the user asked for, and the gap showed up in the most ordinary case there
//! is: drop a band folder holding a single album, and every file shares the
//! parent `Band/Album`, so the "common root" *is* `Band/Album` and stripping
//! it drops both folders — the tracks land flat in the destination, the band
//! and album folders gone. The user dropped a folder; the folder is what they
//! expect to find.
//!
//! So each source carries the base its layout is expressed against, set from
//! what was actually dropped rather than recovered afterwards. Per file, not
//! per batch, which also fixes a second-order oddity: two unrelated folders
//! no longer get forced under whatever distant ancestor they happen to share.

use std::collections::{BTreeSet, HashSet};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

use flaccompagnon_core::scan::is_generated_spectrogram_dir;

use crate::export_names::portable_file_name_key;

use super::paths::{resolve_output_root, validate_output_directory};
use super::{ConvertError, ConvertFormat};

/// One source file and the folder its layout should be mirrored from.
#[derive(Debug, Clone)]
pub struct ConvertSource {
    /// The audio file to convert.
    pub path: PathBuf,
    /// The folder `path`'s position is expressed relative to — the *parent*
    /// of what was dropped, so a dropped folder is itself recreated at the
    /// destination. For a loose file this is simply its own parent, so it
    /// lands directly in the output folder.
    pub base: PathBuf,
}

/// Work out one destination path per source, reproducing each file's position
/// relative to its own [`ConvertSource::base`] under `output_root` — same
/// folders, same nesting, only the root and the extension change.
///
/// A source that (unexpectedly) doesn't live under its base falls back to
/// just its own file name directly under `output_root`, rather than failing
/// the whole batch over one path oddity: a destination that is merely flatter
/// than intended is a far smaller problem than a batch that refuses to run.
/// Paths with parent traversal or colliding destinations are rejected before
/// any worker starts writing.
pub fn plan_batch(
    sources: &[ConvertSource],
    output_root: &Path,
    format: ConvertFormat,
) -> Result<Vec<PathBuf>, ConvertError> {
    let mut destinations = HashSet::new();
    sources
        .iter()
        .map(|s| {
            let rel: &Path = s.path.strip_prefix(&s.base).unwrap_or_else(|_| {
                s.path
                    .file_name()
                    .map(Path::new)
                    .unwrap_or(s.path.as_path())
            });
            if rel.as_os_str().is_empty()
                || rel.components().any(|c| !matches!(c, Component::Normal(_)))
            {
                return Err(ConvertError::Io(
                    s.path.display().to_string(),
                    "invalid relative output path".to_string(),
                ));
            }
            let relative_output = rel.with_extension(format.extension());
            let dest = output_root.join(&relative_output);
            validate_output_directory(output_root, &dest)
                .map_err(|error| ConvertError::Io(dest.display().to_string(), error.to_string()))?;
            // Detect aliases before parallel workers can race for a filename
            // on a case-insensitive or normalization-insensitive volume.
            let key: PathBuf = relative_output.iter().map(portable_file_name_key).collect();
            if !destinations.insert(key) {
                return Err(ConvertError::Io(
                    dest.display().to_string(),
                    "multiple sources have the same output path".to_string(),
                ));
            }
            Ok(dest)
        })
        .collect()
}

/// Companion sweeps in base/root order, with recursion only for dropped folders.
///
/// The outer base sorts first so overlapping drops use the deeper output layout.
///
/// Recovered from the sources rather than passed in: a source's first path
/// component under its base *is* what was dropped. `Band/Album/01.flac`
/// relative to `/music` means `/music/Band` was dropped, so that is the
/// folder to sweep — sweeping `/music` itself would drag in every other band
/// sitting beside it.
fn sweep_roots(sources: &[ConvertSource]) -> BTreeSet<(PathBuf, PathBuf, bool)> {
    sources
        .iter()
        .filter_map(|s| {
            let rel = s.path.strip_prefix(&s.base).ok()?;
            let mut comps = rel.components();
            let first = comps.next()?;
            // A single component means the file sits directly in `base` — it
            // was dropped as a loose file, so the folder to sweep is `base`.
            let recursive = comps.next().is_some();
            let root = if recursive {
                s.base.join(first)
            } else {
                s.base.clone()
            };
            Some((s.base.clone(), root, recursive))
        })
        .collect()
}

/// Copy companion files such as covers, playlists and spectrograms to their
/// corresponding relative positions under `output_root`.
///
/// The selected tracks determine where to look for companion files. Other
/// recognized audio files remain outside the selected conversion.
///
/// ## Overlapping drops
///
/// Dropping a folder *and* something inside it means one neighbouring file is
/// reachable from two sweeps, under two different bases — and those bases give
/// it two *different* destinations (`out/Band/Album/cover.jpg` from `/music`,
/// `out/Album/cover.jpg` from `/music/Band`). So the thing that has to be
/// unique is the **source**, not the destination: deduplicating on the
/// destination lets the same file through twice, which is exactly what it did.
///
/// Which of the two destinations wins then has to be decided rather than left
/// to chance. The sweeps run outermost base first, so the deepest surviving
/// structure wins — consistent with the rest of this module: the user dropped
/// `Band`, so `Band/` is what they expect to find. Sorting also makes the
/// returned list stable, which a `HashSet` iteration order alone was not.
pub fn passthrough_files(
    sources: &[ConvertSource],
    output_root: &Path,
) -> std::io::Result<Vec<PathBuf>> {
    let mut written = Vec::new();
    passthrough_files_cancellable(sources, output_root, &|| false, &mut written)?;
    Ok(written)
}

/// Copy companions until cancelled, recording each published path. Report the
/// first error after attempting the remaining copies.
pub fn passthrough_files_cancellable(
    sources: &[ConvertSource],
    output_root: &Path,
    cancelled: &dyn Fn() -> bool,
    written: &mut Vec<PathBuf>,
) -> io::Result<()> {
    check_cancelled(cancelled)?;
    let sources_to_convert: HashSet<&Path> = sources.iter().map(|s| s.path.as_path()).collect();
    let mut copied: HashSet<PathBuf> = HashSet::new();
    let mut buffer = vec![0_u8; 128 * 1024];
    let mut first_error = None;

    // Resolve the existing prefix even when the chosen output does not exist
    // yet, so aliases through a symlink do not bypass the subtree exclusion.
    let resolved_output = resolve_output_root(output_root)?;
    for (base, root, recursive) in sweep_roots(sources) {
        let walk = walkdir::WalkDir::new(&root).sort_by_file_name();
        let entries = walk.into_iter().filter_entry(|entry| {
            if !entry.file_type().is_dir() {
                return true;
            }
            if !recursive && entry.depth() == 1 && !is_generated_spectrogram_dir(entry.file_name())
            {
                return false;
            }
            entry.path() != output_root
                && entry
                    .path()
                    .canonicalize()
                    .map_or(true, |p| p != resolved_output)
        });
        for entry in entries {
            check_cancelled(cancelled)?;
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) => {
                    first_error.get_or_insert_with(|| error.into());
                    continue;
                }
            };
            // Do not follow file symlinks either: neighbouring files are
            // copies of the selected folder, not arbitrary linked targets.
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.into_path();
            if sources_to_convert.contains(path.as_path())
                || flaccompagnon_core::is_supported_audio(&path)
            {
                continue;
            }
            let Ok(rel) = path.strip_prefix(&base) else {
                continue;
            };
            if rel.components().any(|c| !matches!(c, Component::Normal(_))) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    "invalid relative copy path",
                ));
            }
            // Only after `strip_prefix` succeeded: a file this sweep can't
            // place must stay eligible for a later one that can.
            if !copied.insert(path.clone()) {
                continue;
            }
            let dest = output_root.join(rel);
            match copy_companion(&path, &dest, output_root, cancelled, &mut buffer) {
                Ok(true) => written.push(dest),
                Ok(false) => {}
                Err(error) => {
                    first_error.get_or_insert_with(|| {
                        io::Error::new(
                            error.kind(),
                            format!("{} → {}: {error}", path.display(), dest.display()),
                        )
                    });
                }
            }
        }
    }
    check_cancelled(cancelled)?;
    first_error.map_or(Ok(()), Err)
}

fn check_cancelled(cancelled: &dyn Fn() -> bool) -> io::Result<()> {
    if cancelled() {
        return Err(io::Error::new(io::ErrorKind::Interrupted, "cancelled"));
    }
    Ok(())
}

fn copy_companion(
    source: &Path,
    dest: &Path,
    output_root: &Path,
    cancelled: &dyn Fn() -> bool,
    buffer: &mut [u8],
) -> io::Result<bool> {
    validate_output_directory(output_root, dest)?;
    match dest.symlink_metadata() {
        Ok(_) => return Ok(false),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let parent = dest.parent().unwrap_or(output_root);
    std::fs::create_dir_all(parent)?;
    let mut input = flaccompagnon_core::report::open_regular_file(source)?;
    let mut staged = tempfile::NamedTempFile::new_in(parent)?;
    loop {
        check_cancelled(cancelled)?;
        let count = match input.read(buffer) {
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            result => result?,
        };
        if count == 0 {
            break;
        }
        let chunk = buffer
            .get(..count)
            .ok_or_else(|| io::Error::other("invalid copy read length"))?;
        staged.write_all(chunk)?;
    }
    check_cancelled(cancelled)?;
    match staged.persist_noclobber(dest) {
        Ok(_) => Ok(true),
        Err(error) if error.error.kind() == io::ErrorKind::AlreadyExists => Ok(false),
        Err(error) => Err(error.error),
    }
}

#[cfg(test)]
#[path = "../../tests/unit/convert/layout.rs"]
mod tests;
