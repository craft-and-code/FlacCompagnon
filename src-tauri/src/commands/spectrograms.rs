//! Batch spectrogram rendering: one PNG per track, in a `spectrograms/` folder
//! next to the source file.
//!
//! The spectrogram is the final arbiter when a detection is ambiguous, so this
//! is deliberately a manual action — it writes files, and analysis on its own
//! never does.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::batch::{cancelled, gather_targets, reset_cancel, Progress};
use super::file_name;
use crate::spectrogram;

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

/// Render a spectrogram PNG for every audio file implied by `targets`.
#[tauri::command]
pub async fn generate_spectrograms(
    app: AppHandle,
    targets: Vec<String>,
    size: Option<crate::spectrogram::SpectrogramSize>,
    color: Option<crate::spectrogram::SpectrogramColor>,
) -> Result<SpectroSummary, String> {
    if targets.is_empty() {
        return Err("Nothing to render.".to_string());
    }

    let paths = gather_targets(&targets, true);
    if paths.is_empty() {
        return Err("No supported audio files found.".to_string());
    }
    let total = paths.len();
    let size = size.unwrap_or_default();
    let color = color.unwrap_or_default();

    reset_cancel();
    let app_bg = app.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || {
        let mut rendered = 0usize;
        let mut errors: Vec<String> = Vec::new();
        let mut spectrogram_dirs: Vec<String> = Vec::new();

        for (i, (p, name)) in paths.iter().zip(output_names(&paths)).enumerate() {
            if cancelled() {
                break;
            }
            let _ = app_bg.emit(
                "spectro://progress",
                Progress {
                    current: i,
                    total,
                    file: file_name(p),
                },
            );

            let parent = p.parent().unwrap_or_else(|| Path::new("."));
            let spectrogram_dir = match output_directory(parent) {
                Ok(directory) => directory,
                Err(e) => {
                    errors.push(format!("{}: {e}", file_name(p)));
                    continue;
                }
            };
            let dir_str = spectrogram_dir.to_string_lossy().to_string();
            if !spectrogram_dirs.contains(&dir_str) {
                spectrogram_dirs.push(dir_str);
            }

            let out = spectrogram_dir.join(name);
            match spectrogram::render(p, &out, size, color, &cancelled) {
                Ok(()) => rendered += 1,
                Err(e) => errors.push(format!("{}: {e}", file_name(p))),
            }
        }

        SpectroSummary {
            total,
            rendered,
            // Derived rather than counted in parallel with `errors`: the two
            // were incremented separately before, which is one edit away from
            // reporting a failure count that doesn't match the error list.
            failed: errors.len(),
            spectrogram_dirs,
            errors,
        }
    })
    .await
    .map_err(|e| e.to_string())?;

    let _ = app.emit(
        "spectro://progress",
        Progress {
            current: summary.rendered + summary.failed,
            total,
            file: String::new(),
        },
    );

    Ok(summary)
}

#[cfg(test)]
#[path = "../../tests/unit/commands/spectrograms.rs"]
mod tests;
