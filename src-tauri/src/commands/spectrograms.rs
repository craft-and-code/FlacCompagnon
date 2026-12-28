//! Batch spectrogram rendering: one PNG per track, in a `spectrograms/` folder
//! next to the source file.
//!
//! The spectrogram is the final arbiter when a detection is ambiguous, so this
//! is deliberately a manual action — it writes files, and analysis on its own
//! never does.

use std::{
    collections::HashSet,
    path::{Path, PathBuf},
};

use flaccompagnon_core::inspection::PreviewSink;
use flaccompagnon_services::spectrogram::{batch_directory, output_plan};
use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, Emitter};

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

// These are paths from the listing. A directory replacing a track must be
// reported as a failed track because its contents were never selected.
fn spectrogram_inputs(targets: &[String]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    targets
        .iter()
        .map(Path::new)
        .filter(|path| seen.insert(*path))
        .map(Path::to_owned)
        .collect()
}

fn render_track(
    input: &Path,
    name: String,
    size: SpectrogramSize,
    color: SpectrogramColor,
    preview: Option<PreviewSink<'_>>,
    should_cancel: &dyn Fn() -> bool,
) -> Result<PathBuf, String> {
    let directory = batch_directory(input)?;
    spectrogram::render(
        input,
        &directory.join(name),
        size,
        color,
        preview,
        should_cancel,
    )?;
    Ok(directory)
}

fn render_batch(
    paths: &[PathBuf],
    size: SpectrogramSize,
    color: SpectrogramColor,
    preview: Option<&Channel>,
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

        let label = file_name(&path);
        let sink = super::inspection::stream::for_file(preview, &label, size.dimensions());
        match render_track(
            &path,
            name,
            size,
            color,
            preview.map(|_| &sink as PreviewSink<'_>),
            should_cancel,
        ) {
            Ok(directory) => {
                rendered += 1;
                let directory = directory.to_string_lossy().into_owned();
                if !spectrogram_dirs.contains(&directory) {
                    spectrogram_dirs.push(directory);
                }
            }
            Err(_) if should_cancel() => break,
            Err(error) => {
                if let Some(preview) = preview {
                    super::inspection::stream::export_file(preview, &label, true);
                }
                errors.push(format!("{}: {error}", path.display()));
            }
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
    preview: Channel,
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
            Some(&preview),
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
