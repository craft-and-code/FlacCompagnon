//! Batch spectrogram rendering: one PNG per track, in a `spectrograms/` folder
//! next to the source file.
//!
//! The spectrogram is the final arbiter when a detection is ambiguous, so this
//! is deliberately a manual action — it writes files, and analysis on its own
//! never does.

use std::collections::{BTreeSet, HashSet};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use flaccompagnon_core::is_supported_audio;
use flaccompagnon_services::export_names::portable_file_name_key;
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::batch::{start_batch, Progress};
use super::file_name;
use crate::spectrogram::{self, SpectrogramColor, SpectrogramSize};

/// Summary returned after a spectrogram batch.
#[derive(Clone, Serialize)]
pub struct SpectroSummary {
    total: usize,
    rendered: usize,
    failed: usize,
    cancelled: bool,
    spectrogram_dirs: Vec<String>,
    errors: Vec<String>,
}

// This generated directory is chosen by the app, not by a destination picker.
// A pre-existing link must not redirect output into another folder.
pub(super) fn output_directory(parent: &Path) -> std::io::Result<PathBuf> {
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

// These are paths from the listing. A directory replacing a track must be
// reported as a failed track because its contents were never selected.
fn spectrogram_inputs(targets: &[String]) -> Vec<PathBuf> {
    let mut paths: Vec<_> = targets.iter().map(PathBuf::from).collect();
    paths.sort();
    paths.dedup();
    paths
}

fn output_plan(paths: &[PathBuf], should_cancel: &dyn Fn() -> bool) -> Vec<(PathBuf, String)> {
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
    siblings
        .into_iter()
        .zip(names)
        .filter(|(path, _)| requested.contains(path.as_path()))
        .collect()
}

fn render_track(
    input: &Path,
    name: String,
    size: SpectrogramSize,
    color: SpectrogramColor,
    should_cancel: &dyn Fn() -> bool,
) -> Result<PathBuf, String> {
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
    spectrogram::render(input, &directory.join(name), size, color, should_cancel)?;
    Ok(directory)
}

fn render_batch(
    paths: &[PathBuf],
    size: SpectrogramSize,
    color: SpectrogramColor,
    should_cancel: &dyn Fn() -> bool,
    mut on_progress: impl FnMut(Progress),
) -> SpectroSummary {
    let mut rendered = 0;
    let mut errors = Vec::new();
    let mut spectrogram_dirs = Vec::new();

    for (i, (path, name)) in output_plan(paths, should_cancel).into_iter().enumerate() {
        if should_cancel() {
            break;
        }
        on_progress(Progress {
            current: i,
            total: paths.len(),
            file: file_name(&path),
        });

        match render_track(&path, name, size, color, should_cancel) {
            Ok(directory) => {
                rendered += 1;
                let directory = directory.to_string_lossy().into_owned();
                if !spectrogram_dirs.contains(&directory) {
                    spectrogram_dirs.push(directory);
                }
            }
            Err(_) if should_cancel() => break,
            Err(error) => errors.push(format!("{}: {error}", path.display())),
        }
    }

    let total = paths.len();
    let failed = errors.len();
    SpectroSummary {
        total,
        rendered,
        failed,
        cancelled: rendered + failed < total && should_cancel(),
        spectrogram_dirs,
        errors,
    }
}

/// Render a spectrogram PNG for each listed audio file in `targets`.
#[tauri::command]
pub async fn generate_spectrograms(
    app: AppHandle,
    targets: Vec<String>,
    size: Option<SpectrogramSize>,
    color: Option<SpectrogramColor>,
) -> Result<SpectroSummary, String> {
    if targets.is_empty() {
        return Err("Nothing to render.".to_string());
    }

    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        let paths = spectrogram_inputs(&targets);
        let summary = render_batch(
            &paths,
            size.unwrap_or_default(),
            color.unwrap_or_default(),
            &|| batch.cancelled(),
            |progress| {
                let _ = app.emit("spectro://progress", progress);
            },
        );
        let _ = app.emit(
            "spectro://progress",
            Progress {
                current: summary.rendered + summary.failed,
                total: summary.total,
                file: String::new(),
            },
        );
        summary
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "../../tests/unit/commands/spectrograms.rs"]
mod tests;
