//! Batch spectrogram rendering: one PNG per track, in a `spectrograms/` folder
//! next to the source file.
//!
//! The spectrogram is the final arbiter when a detection is ambiguous, so this
//! is deliberately a manual action — it writes files, and analysis on its own
//! never does.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use flaccompagnon_core::{is_supported_audio, list_audio_files};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::batch::{cancelled, reset_cancel, Progress};
use super::file_name;
use crate::spectrogram::{self, SpectrogramColor, SpectrogramSize};

/// Summary returned after a spectrogram batch.
#[derive(Clone, Serialize)]
pub struct SpectroSummary {
    total: usize,
    rendered: usize,
    failed: usize,
    spectrogram_dirs: Vec<String>,
    errors: Vec<String>,
}

// This generated directory is chosen by the app, not by a destination picker.
// A pre-existing link must not redirect output into another folder.
fn output_directory(parent: &Path) -> std::io::Result<PathBuf> {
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
    // different track's name. Fold case for case-insensitive output volumes.
    let reserved: HashSet<_> = tracks
        .iter()
        .map(|&(parent, stem)| (parent, stem.to_lowercase()))
        .collect();
    let mut used = HashSet::new();
    tracks
        .into_iter()
        .map(|(parent, stem)| {
            if used.insert((parent, stem.to_lowercase())) {
                return format!("{stem}.png");
            }
            let mut suffix = 2;
            loop {
                let name = format!("{stem} ({suffix})");
                let key = (parent, name.to_lowercase());
                if !reserved.contains(&key) && used.insert(key) {
                    return format!("{name}.png");
                }
                suffix += 1;
            }
        })
        .collect()
}

// Keep explicit audio paths even when they are unreachable. The listing may
// predate a NAS disconnection or a file move, and those tracks still need a result.
fn spectrogram_inputs(targets: &[String]) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for target in targets {
        let path = Path::new(target);
        if path.is_dir() {
            paths.extend(list_audio_files(path, true));
        } else if is_supported_audio(path) {
            paths.push(path.to_path_buf());
        }
    }
    paths.sort();
    paths.dedup();
    paths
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

    for (i, (path, name)) in paths.iter().zip(output_names(paths)).enumerate() {
        if should_cancel() {
            break;
        }
        on_progress(Progress {
            current: i,
            total: paths.len(),
            file: file_name(path),
        });

        match render_track(path, name, size, color, should_cancel) {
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

    SpectroSummary {
        total: paths.len(),
        rendered,
        failed: errors.len(),
        spectrogram_dirs,
        errors,
    }
}

/// Render a spectrogram PNG for every audio file implied by `targets`.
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

    reset_cancel();
    let app_bg = app.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || {
        let paths = spectrogram_inputs(&targets);
        if paths.is_empty() {
            return Err("No supported audio files found.".to_string());
        }
        Ok(render_batch(
            &paths,
            size.unwrap_or_default(),
            color.unwrap_or_default(),
            &cancelled,
            |progress| {
                let _ = app_bg.emit("spectro://progress", progress);
            },
        ))
    })
    .await
    .map_err(|e| e.to_string())??;

    let _ = app.emit(
        "spectro://progress",
        Progress {
            current: summary.rendered + summary.failed,
            total: summary.total,
            file: String::new(),
        },
    );

    Ok(summary)
}

#[cfg(test)]
#[path = "../../tests/unit/commands/spectrograms.rs"]
mod tests;
