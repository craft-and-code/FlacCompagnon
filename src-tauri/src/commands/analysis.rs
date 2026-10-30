//! Running the detector over a set of dropped or selected targets.
//!
//! Analysis never modifies the files it scans — they are opened read-only, in
//! `core`, and nothing here writes anything.

use std::path::Path;

use flaccompagnon_core::{self as core, FolderReport, ScanOptions};
use tauri::{AppHandle, Emitter};

use super::batch::{
    cancelled, display_root, gather_targets, parallel_map_ordered, reset_cancel, Progress,
};
use super::file_name;

/// Analyze the dropped/selected `targets` — any mix of audio files and folders —
/// and return the structured result. No files are written; use the commands in
/// [`super::report`] for that.
#[tauri::command]
pub async fn analyze_paths(app: AppHandle, targets: Vec<String>) -> Result<FolderReport, String> {
    if targets.is_empty() {
        return Err("Nothing to analyze.".to_string());
    }
    let mut opts = ScanOptions::default();
    let paths = gather_targets(&targets, opts.recursive);
    if paths.is_empty() {
        return Err("No supported audio files found.".to_string());
    }
    if paths
        .iter()
        .any(|path| core::spectrogram::requires_dsd_decoder(path))
    {
        opts.ffmpeg = crate::ffmpeg::resolve_ffmpeg();
    }
    let total = paths.len();
    let root_str = display_root(&targets);

    reset_cancel();
    let app_bg = app.clone();
    // Files are independent and CPU-bound, so they are analyzed in parallel;
    // `parallel_map_ordered` is what guarantees the results still come back in
    // the sorted order the report depends on. See its docs for why that isn't
    // free.
    let report_opt = tauri::async_runtime::spawn_blocking(move || {
        let Some(mut files) = parallel_map_ordered(
            &paths,
            cancelled,
            |path| core::analyze_file_cancellable(path, &opts, &cancelled),
            |done, path| {
                let _ = app_bg.emit(
                    "analyze://progress",
                    Progress {
                        // The bar shows how many are *finished behind* this
                        // one, so it reads 0/N while the first is still going.
                        current: done.saturating_sub(1),
                        total,
                        file: file_name(path),
                    },
                );
            },
        ) else {
            return Ok(None);
        };

        let _ = app_bg.emit(
            "analyze://progress",
            Progress {
                current: total,
                total,
                file: "Album loudness".into(),
            },
        );
        core::album_loudness::analyze(&mut files, &cancelled)?;
        Ok::<_, String>(Some(core::folder_report(Path::new(&root_str), files)))
    })
    .await
    .map_err(|e| e.to_string())??;

    let report = report_opt.ok_or_else(|| "cancelled".to_string())?;

    let _ = app.emit(
        "analyze://progress",
        Progress {
            current: total,
            total,
            file: String::new(),
        },
    );
    Ok(report)
}
