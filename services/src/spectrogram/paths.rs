//! Stable PNG destinations beside the audio, shared by the GUI and CLI.

use crate::export_names::portable_file_name_key;
use flaccompagnon_core::is_supported_audio;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// Create or reuse the real spectrograms folder beside an audio file.
// This generated directory is chosen by the app, not by a destination picker.
// A pre-existing link must not redirect output into another folder.
pub fn output_directory(parent: &Path) -> std::io::Result<PathBuf> {
    let directory = parent.join("spectrograms");
    match std::fs::create_dir(&directory) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(error),
    }
    if !directory.symlink_metadata()?.file_type().is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Spectrogram output folder must be a directory, not a symbolic link or file.",
        ));
    }
    Ok(directory)
}

// A source name can already fill a filesystem component. Keep room for
// both the disambiguating suffix and the extension without splitting UTF-8.
fn output_stem(stem: &str, suffix: &str) -> String {
    const MAX_FILENAME_BYTES: usize = 255;
    let budget = MAX_FILENAME_BYTES - ".png".len() - suffix.len();
    let end = stem.floor_char_boundary(budget);
    format!("{}{suffix}", &stem[..end])
}

fn output_names(paths: &[PathBuf]) -> Vec<String> {
    let tracks: Vec<_> = paths
        .iter()
        .map(|path| {
            (
                path.parent(),
                path.file_stem().and_then(|s| s.to_str()).unwrap_or("track"),
            )
        })
        .collect();
    // Reserve the ordinary names first so a generated suffix cannot take a
    // different track's name. Account for case and equivalent Unicode spellings.
    let reserved: HashSet<_> = tracks
        .iter()
        .map(|&(parent, stem)| {
            (
                parent,
                portable_file_name_key(OsStr::new(&output_stem(stem, ""))),
            )
        })
        .collect();
    let mut used = HashSet::new();
    tracks
        .into_iter()
        .map(|(parent, stem)| {
            let ordinary = output_stem(stem, "");
            if used.insert((parent, portable_file_name_key(OsStr::new(&ordinary)))) {
                return format!("{ordinary}.png");
            }
            let mut suffix = 2;
            loop {
                let name = output_stem(stem, &format!(" ({suffix})"));
                let key = (parent, portable_file_name_key(OsStr::new(&name)));
                if !reserved.contains(&key) && used.insert(key) {
                    return format!("{name}.png");
                }
                suffix += 1;
            }
        })
        .collect()
}

/// Pair each requested track with its PNG filename in the requested order.
/// Assign names in a stable sibling order so a change of display order cannot move a PNG to another track.
pub fn output_plan(paths: &[PathBuf], should_cancel: &dyn Fn() -> bool) -> Vec<(PathBuf, String)> {
    let requested: HashSet<_> = paths.iter().map(PathBuf::as_path).collect();
    let parents: HashSet<_> = paths.iter().filter_map(|path| path.parent()).collect();
    let mut siblings: BTreeSet<_> = paths.iter().cloned().collect();
    // Reserve names for audio siblings even when their rows have been removed
    // from the list. This keeps a filtered batch from overwriting their PNGs.
    for parent in parents {
        if should_cancel() {
            break;
        }
        let directory = if parent.as_os_str().is_empty() {
            Path::new(".")
        } else {
            parent
        };
        let Ok(entries) = std::fs::read_dir(directory) else {
            continue;
        };
        for entry in entries
            .take_while(|_| !should_cancel())
            .filter_map(Result::ok)
        {
            let path = parent.join(entry.file_name());
            if is_supported_audio(&path)
                && entry
                    .file_type()
                    .is_ok_and(|kind| kind.is_file() || kind.is_symlink())
            {
                siblings.insert(path);
            }
        }
    }
    let siblings: Vec<_> = siblings.into_iter().collect();
    let names = output_names(&siblings);
    let mut planned: HashMap<_, _> = siblings
        .into_iter()
        .zip(names)
        .filter(|(path, _)| requested.contains(path.as_path()))
        .collect();
    paths
        .iter()
        .filter_map(|path| planned.remove(path).map(|name| (path.clone(), name)))
        .collect()
}

/// Prepare a batch destination only for a supported, regular track.
pub fn batch_directory(input: &Path) -> Result<PathBuf, String> {
    let metadata = input
        .metadata()
        .map_err(|error| format!("Cannot access the audio file: {error}"))?;
    if !metadata.is_file() {
        return Err("The audio path is not a regular file.".into());
    }
    if !is_supported_audio(input) {
        return Err("Unsupported audio path.".into());
    }
    let parent = input.parent().unwrap_or_else(|| Path::new("."));
    let directory = output_directory(parent).map_err(|error| {
        format!(
            "Cannot prepare the output folder {}: {error}",
            parent.join("spectrograms").display()
        )
    })?;
    Ok(directory)
}

#[cfg(test)]
#[path = "../../tests/unit/spectrogram/paths.rs"]
mod tests;
