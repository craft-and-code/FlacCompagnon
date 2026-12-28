//! The PDF report of the chosen tracks: measure every chart, then write one file.

use std::path::Path;

use flaccompagnon_core::{self as core, FileAnalysis};
use flaccompagnon_services::pdf_report::{self, ReportInfo, ReportTrack};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle, Emitter};

use super::batch::{start_batch, Progress};
use super::report::{report_write_error, stem_with_ext};

/// One chosen row, with its warnings worded exactly as the list shows them.
#[derive(Deserialize)]
pub struct PdfTrack {
    file: FileAnalysis,
    warnings: Vec<String>,
}

/// What was written. `without_charts` names tracks whose page has only tables.
#[derive(Debug, Serialize)]
pub struct PdfSummary {
    path: String,
    tracks: usize,
    cancelled: bool,
    without_charts: Vec<String>,
}

fn write_pdf(
    dest: &Path,
    tracks: &[PdfTrack],
    created: &str,
    preview: &Channel,
    cancelled: &dyn Fn() -> bool,
    mut on_progress: impl FnMut(Progress),
) -> Result<PdfSummary, String> {
    core::report::validate_destination(dest)
        .map_err(|error| report_write_error(dest, "PDF", &error))?;
    let total = tracks.len();
    let mut summary = PdfSummary {
        path: dest.to_string_lossy().into_owned(),
        tracks: total,
        cancelled: false,
        without_charts: Vec::new(),
    };
    let mut pages = Vec::with_capacity(total);
    for (current, PdfTrack { file, warnings }) in tracks.iter().enumerate() {
        on_progress(Progress {
            current,
            total,
            file: file.file_name.clone(),
        });
        let sink = super::inspection::stream::for_file(
            Some(preview),
            &file.file_name,
            pdf_report::SPECTROGRAM_SIZE,
        );
        // A file that failed its analysis has no measurements to illustrate.
        let charts = match &file.error {
            Some(error) => Err(error.clone()),
            None => pdf_report::measure_charts_with_preview(
                Path::new(&file.path),
                file.file_crc32.as_deref(),
                crate::ffmpeg::resolve_ffmpeg,
                &sink,
                cancelled,
            ),
        };
        if cancelled() {
            summary.cancelled = true;
            return Ok(summary);
        }
        if charts.is_err() {
            super::inspection::stream::export_file(preview, &file.file_name, true);
            summary.without_charts.push(file.file_name.clone());
        }
        pages.push(ReportTrack {
            analysis: file,
            warnings,
            charts,
        });
    }
    on_progress(Progress {
        current: total,
        total,
        file: String::new(),
    });
    let info = ReportInfo {
        generator: concat!("FlacCompagnon ", env!("CARGO_PKG_VERSION")),
        created,
    };
    let Some(bytes) = pdf_report::render_cancellable(&pages, &info, cancelled)
        .map_err(|error| format!("Cannot create the PDF report: {error}"))?
    else {
        summary.cancelled = true;
        return Ok(summary);
    };
    match core::report::write_atomic_bytes_cancellable(dest, &bytes, cancelled) {
        Err(_) if cancelled() => summary.cancelled = true,
        Err(error) => return Err(report_write_error(dest, "PDF", &error)),
        Ok(()) => {}
    }
    Ok(summary)
}

/// Write one PDF covering `tracks` in the given order. Audio files are only
/// read; a cancelled report leaves an existing destination untouched.
#[tauri::command]
pub async fn save_pdf_report(
    app: AppHandle,
    dest: String,
    tracks: Vec<PdfTrack>,
    created: String,
    preview: Channel,
) -> Result<PdfSummary, String> {
    if tracks.is_empty() {
        return Err("Select at least one track.".into());
    }
    let dest = stem_with_ext(&dest, "pdf")?;
    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        write_pdf(
            &dest,
            &tracks,
            &created,
            &preview,
            &|| batch.cancelled(),
            |progress| {
                let _ = app.emit("pdf://progress", progress);
            },
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
#[path = "../../tests/unit/commands/pdf_report.rs"]
mod tests;
