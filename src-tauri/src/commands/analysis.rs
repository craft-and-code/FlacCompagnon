//! Running the detector over a set of dropped or selected targets.
//!
//! Analysis never modifies the files it scans — they are opened read-only, in
//! `core`, and nothing here writes anything.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};

use flaccompagnon_core::{
    self as core, analysis::lossy::supports_bandwidth_check,
    decode::flac_md5::can_reuse_verification, AnalysisKind, AnalysisSelection, FileAnalysis,
    FlacMd5Status, FolderReport, ScanOptions,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use super::album_loudness::{changed_album_sources, invalidate_album_evidence};
use super::analysis_status::Tracker;
use super::batch::{display_root, parallel_map_completed, start_batch, worker_count, Progress};
use super::file_name;

/// Previously listed track, with the information needed for album measurements.
#[derive(Deserialize)]
pub struct ListedTrack {
    pub(super) path: PathBuf,
    #[serde(flatten)]
    pub(super) evidence: ListedEvidence,
}

#[derive(Deserialize)]
pub(super) struct ListedEvidence {
    size_bytes: u64,
    modified_unix: Option<i64>,
    modified_subsec_nanos: Option<u32>,
    analysis_failed: bool,
    format: String,
    codec: Option<String>,
    channels: usize,
    declared_bits: Option<u32>,
    bit_depth_revision: Option<u32>,
    signal_revision: Option<u32>,
    samples_per_channel: Option<u64>,
    spectral_rolloff_85_hz: Option<f64>,
    decoder_provenance: Option<String>,
    flac_md5: Option<FlacMd5Status>,
    file_md5: Option<String>,
    #[serde(default)]
    lossy_bandwidth_checked: bool,
    pub(super) has_album_evidence: bool,
    /// The checks this row's measurements cover; `None` means all of them.
    #[serde(default)]
    analyses_run: Option<Vec<String>>,
}

impl ListedEvidence {
    pub(super) fn check_album_track(&self) -> Result<(), &'static str> {
        core::album_loudness::check_track(
            self.analysis_failed,
            self.flac_md5.as_ref(),
            self.analyses_run.as_deref(),
        )
    }

    fn modified(&self) -> Option<(i64, u32)> {
        self.modified_unix.zip(self.modified_subsec_nanos)
    }

    fn decoder_is_current(&self) -> bool {
        core::provenance::decoder_is_current(
            &self.format,
            self.codec.as_deref(),
            self.channels,
            self.declared_bits,
            self.decoder_provenance.as_deref(),
        )
    }

    pub(super) fn is_current(&self, path: &Path) -> bool {
        !self.analysis_failed
            && self.decoder_is_current()
            && path.metadata().is_ok_and(|metadata| {
                core::matches_source_metadata(&metadata, self.size_bytes, self.modified())
            })
    }

    pub(super) fn matches_album_source(&self, file: &FileAnalysis) -> bool {
        !self.analysis_failed
            && file.error.is_none()
            && !matches!(file.flac_md5, Some(FlacMd5Status::Mismatch))
            && self.decoder_is_current()
            && self.size_bytes == file.size_bytes
            && self.modified().is_some_and(|modified| {
                file.modified_unix.zip(file.modified_subsec_nanos) == Some(modified)
            })
            && self
                .file_md5
                .as_deref()
                .zip(file.file_md5.as_deref())
                .is_none_or(|(previous, fresh)| previous.eq_ignore_ascii_case(fresh))
    }

    /// The checks this row was measured with.
    fn coverage(&self) -> Option<AnalysisSelection> {
        match &self.analyses_run {
            None => Some(AnalysisSelection::all()),
            Some(names) => AnalysisSelection::from_names(names).ok(),
        }
    }

    fn rescan_selection(&self, path: &Path, requested: AnalysisSelection) -> AnalysisSelection {
        match self.coverage() {
            Some(previous) if self.is_current(path) => requested.union(previous),
            _ => requested,
        }
    }

    fn can_reuse_analysis(&self, path: &Path, selection: AnalysisSelection) -> bool {
        core::provenance::depth_is_current(self.declared_bits, self.bit_depth_revision, selection)
            && core::provenance::signal_is_current_with_spectrum(
                self.channels,
                self.signal_revision,
                selection,
                self.samples_per_channel,
                self.spectral_rolloff_85_hz,
            )
            && (self.lossy_bandwidth_checked
                || !supports_bandwidth_check(self.codec.as_deref())
                || !selection.enabled(AnalysisKind::Spectrum))
            && (!selection.enabled(AnalysisKind::FlacMd5)
                // Keep a completed desktop mismatch visible until the source changes.
                || matches!(self.flac_md5, Some(FlacMd5Status::Mismatch))
                || can_reuse_verification(
                    &self.format,
                    self.codec.as_deref(),
                    self.flac_md5.as_ref(),
                ))
            && self.coverage().is_some_and(|coverage| {
                coverage.covers_for_profile(selection, self.codec.as_deref(), self.declared_bits)
            })
            && self.is_current(path)
    }
}

/// Results from this scan, including completed files from an interrupted run.
#[derive(Serialize)]
pub struct AnalysisBatch {
    report: FolderReport,
    skipped: usize,
    cancelled: bool,
    changed_paths: Vec<String>,
    album_updates: HashMap<String, Option<Value>>,
}

fn analysis_paths(
    targets: &[String],
    listed: &HashMap<PathBuf, ListedEvidence>,
    recursive: bool,
    selection: AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Vec<PathBuf>, usize), String> {
    let Some(paths) = core::gather_targets_cancellable(targets, recursive, cancelled) else {
        return Ok((Vec::new(), 0));
    };
    if paths.is_empty() {
        return Err("No supported audio files found.".to_string());
    }
    let mut pending = Vec::new();
    let mut skipped = 0;
    for path in paths {
        if cancelled() {
            return Ok((Vec::new(), 0));
        }
        if listed
            .get(&path)
            .is_some_and(|record| record.can_reuse_analysis(&path, selection))
        {
            skipped += 1;
        } else {
            pending.push(path);
        }
    }
    Ok((pending, skipped))
}

fn analyze_track(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<FileAnalysis> {
    if cancelled() {
        return None;
    }
    // Some analysis stages can finish after a cancellation request. Keep
    // their result if no stage actually interrupted this track.
    let interrupted = AtomicBool::new(false);
    let result = core::analyze_file_selected_cancellable(path, opts, selection, &|| {
        if cancelled() {
            interrupted.store(true, Ordering::Relaxed);
            true
        } else {
            false
        }
    });
    (!interrupted.load(Ordering::Relaxed)).then_some(result)
}

/// Analyze new or changed audio files from the dropped or selected targets.
/// A cancelled scan returns its completed tracks. Analysis writes no files.
#[tauri::command]
pub async fn analyze_paths(
    app: AppHandle,
    targets: Vec<String>,
    listed: Vec<ListedTrack>,
    analyses: Option<Vec<String>>,
) -> Result<AnalysisBatch, String> {
    if targets.is_empty() {
        return Err("Nothing to analyze.".to_string());
    }
    // Settings › Checks to run; `None` runs every check.
    let selection = match analyses {
        Some(names) => AnalysisSelection::from_names(names)?,
        None => AnalysisSelection::all(),
    };
    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        let cancelled = || batch.cancelled();
        let listed = listed
            .into_iter()
            .map(|track| (track.path, track.evidence))
            .collect();
        let mut opts = ScanOptions::default();
        let root = display_root(&targets);
        let tracker = Arc::new(Tracker::new(app.clone(), root.clone()));
        let (paths, skipped) =
            analysis_paths(&targets, &listed, opts.recursive, selection, &cancelled)?;
        let total = paths.len();
        tracker.scanned(&paths, skipped, worker_count(total));
        if paths
            .iter()
            .take_while(|_| !cancelled())
            .any(|path| core::spectrogram::requires_dsd_decoder(path))
        {
            opts.ffmpeg = crate::ffmpeg::resolve_ffmpeg();
        }
        let progress = |current, file| {
            let _ = app.emit(
                "analyze://progress",
                Progress {
                    current,
                    total,
                    file,
                },
            );
        };
        let files = tracker.ticking(|| {
            parallel_map_completed(
                &paths,
                cancelled,
                |path| {
                    let hook = Arc::clone(&tracker);
                    let at = path.clone();
                    // A re-measured row keeps the checks it already had.
                    let wanted = listed
                        .get(path)
                        .map_or(selection, |record| record.rescan_selection(path, selection));
                    let result = core::with_stage_hook(
                        move |stage| hook.stage(&at, stage),
                        || analyze_track(path, &opts, wanted, &cancelled),
                    );
                    tracker.finish(path, result.as_ref());
                    result
                },
                |done, path| progress(done.saturating_sub(1), file_name(path)),
            )
        });
        let changed_paths = changed_album_sources(&files, &listed);
        let album_updates = invalidate_album_evidence(&changed_paths, &listed);
        Ok(AnalysisBatch {
            report: core::folder_report(Path::new(&root), files),
            skipped,
            cancelled: cancelled(),
            changed_paths,
            album_updates,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
#[path = "../../tests/unit/commands/analysis.rs"]
mod tests;
