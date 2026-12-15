//! Running the detector over a set of dropped or selected targets.
//!
//! Analysis never modifies the files it scans — they are opened read-only, in
//! `core`, and nothing here writes anything.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use flaccompagnon_core::{
    self as core, album_loudness, analysis::lossy::supports_bandwidth_check, FileAnalysis,
    FolderReport, ScanOptions,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use super::batch::{cancelled, display_root, parallel_map_completed, reset_cancel, Progress};
use super::file_name;

/// Previously listed track, with the information needed for album measurements.
#[derive(Deserialize)]
pub struct ListedTrack {
    path: PathBuf,
    #[serde(flatten)]
    evidence: ListedEvidence,
}

#[derive(Deserialize)]
struct ListedEvidence {
    size_bytes: u64,
    modified_unix: Option<i64>,
    modified_subsec_nanos: Option<u32>,
    analysis_failed: bool,
    codec: Option<String>,
    #[serde(default)]
    lossy_bandwidth_checked: bool,
    album_eligible: bool,
    has_album_evidence: bool,
    album_evidence_complete: bool,
}

impl ListedEvidence {
    fn is_current(&self, path: &Path) -> bool {
        !self.analysis_failed
            && (self.lossy_bandwidth_checked || !supports_bandwidth_check(self.codec.as_deref()))
            && path.metadata().is_ok_and(|metadata| {
                metadata.is_file()
                    && self.size_bytes == metadata.len()
                    && core::source_modified_time(&metadata).is_some_and(|(seconds, nanos)| {
                        self.modified_unix == Some(seconds)
                            && self
                                .modified_subsec_nanos
                                .is_none_or(|saved| saved == nanos)
                    })
            })
    }
}

/// Results from this scan, including completed files from an interrupted run.
#[derive(Serialize)]
pub struct AnalysisBatch {
    report: FolderReport,
    skipped: usize,
    cancelled: bool,
    album_updates: HashMap<String, Option<Value>>,
}

fn analysis_paths(
    targets: &[String],
    listed: &HashMap<PathBuf, ListedEvidence>,
    recursive: bool,
    cancelled: &dyn Fn() -> bool,
) -> Result<(Vec<PathBuf>, Vec<PathBuf>), String> {
    let Some(paths) = core::gather_targets_cancellable(targets, recursive, cancelled) else {
        return Ok((Vec::new(), Vec::new()));
    };
    if paths.is_empty() {
        return Err("No supported audio files found.".to_string());
    }
    let mut pending = Vec::new();
    let mut skipped = Vec::new();
    for path in paths {
        if cancelled() {
            return Ok((Vec::new(), Vec::new()));
        }
        if listed
            .get(&path)
            .is_some_and(|record| record.is_current(&path))
        {
            skipped.push(path);
        } else {
            pending.push(path);
        }
    }
    Ok((pending, skipped))
}

fn analyze_track(
    path: &Path,
    opts: &ScanOptions,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Option<FileAnalysis> {
    if cancelled() {
        return None;
    }
    // Some analysis stages can finish after a cancellation request. Keep
    // their result if no stage actually interrupted this track.
    let interrupted = AtomicBool::new(false);
    let result = core::analyze_file_cancellable(path, opts, &|| {
        if cancelled() {
            interrupted.store(true, Ordering::Relaxed);
            true
        } else {
            false
        }
    });
    (!interrupted.load(Ordering::Relaxed)).then_some(result)
}

fn update_album_loudness(
    fresh: &mut [FileAnalysis],
    listed: &HashMap<PathBuf, ListedEvidence>,
    skipped: &[PathBuf],
    cancelled: &dyn Fn() -> bool,
) -> HashMap<String, Option<Value>> {
    let mut albums = BTreeMap::<PathBuf, BTreeMap<PathBuf, bool>>::new();
    let mut fresh_rows = HashMap::new();
    for (index, file) in fresh.iter().enumerate() {
        let path = PathBuf::from(&file.path);
        albums
            .entry(album_loudness::album_folder(&path))
            .or_default()
            .insert(path.clone(), album_loudness::can_measure(file));
        fresh_rows.insert(path, index);
    }

    let mut updates = HashMap::new();
    if fresh.is_empty() && (skipped.is_empty() || cancelled()) {
        return updates;
    }
    // A previous scan may have been interrupted before the album pass.
    // Finish missing album evidence without repeating track analysis.
    if !skipped.is_empty() && !cancelled() {
        let measured: HashSet<_> = listed
            .iter()
            .filter(|(_, evidence)| evidence.album_evidence_complete)
            .map(|(path, _)| album_loudness::album_folder(path))
            .collect();
        for album in skipped
            .iter()
            .map(|path| album_loudness::album_folder(path))
        {
            if !measured.contains(&album) {
                albums.entry(album).or_default();
            }
        }
    }
    if albums.is_empty() {
        return updates;
    }

    // Include every listed member of an affected album. Any previous proof
    // for a changed membership is superseded even if this pass is interrupted.
    for (path, evidence) in listed {
        if fresh_rows.contains_key(path) {
            continue;
        }
        if let Some(members) = albums.get_mut(&album_loudness::album_folder(path)) {
            members.insert(path.clone(), evidence.album_eligible);
            if evidence.has_album_evidence {
                updates.insert(path.to_string_lossy().into_owned(), None);
            }
        }
    }
    for members in albums.into_values() {
        if cancelled() {
            break;
        }
        if !members.values().all(|eligible| *eligible) {
            continue;
        }
        let paths = members.into_keys().collect::<Vec<_>>();
        let Ok(proof) = album_loudness::measure(&paths, [], cancelled) else {
            break;
        };
        if let Some(first) = paths.first() {
            if let Some(&index) = fresh_rows.get(first) {
                fresh[index].album_loudness = Some(proof);
            } else {
                updates.insert(first.to_string_lossy().into_owned(), Some(proof));
            }
        }
    }
    updates
}

/// Analyze new or changed audio files from the dropped or selected targets.
/// A cancelled scan returns its completed tracks. Analysis writes no files.
#[tauri::command]
pub async fn analyze_paths(
    app: AppHandle,
    targets: Vec<String>,
    listed: Vec<ListedTrack>,
) -> Result<AnalysisBatch, String> {
    if targets.is_empty() {
        return Err("Nothing to analyze.".to_string());
    }
    reset_cancel();
    tauri::async_runtime::spawn_blocking(move || {
        let listed = listed
            .into_iter()
            .map(|track| (track.path, track.evidence))
            .collect();
        let mut opts = ScanOptions::default();
        let (paths, skipped) = analysis_paths(&targets, &listed, opts.recursive, &cancelled)?;
        let total = paths.len();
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
        let mut files = parallel_map_completed(
            &paths,
            cancelled,
            |path| analyze_track(path, &opts, &cancelled),
            |done, path| progress(done.saturating_sub(1), file_name(path)),
        );
        if !files.is_empty() && !cancelled() {
            progress(total, "Album loudness".into());
        }
        let album_updates = update_album_loudness(&mut files, &listed, &skipped, &cancelled);
        let cancelled = cancelled();
        if !cancelled {
            progress(total, String::new());
        }
        Ok(AnalysisBatch {
            report: core::folder_report(Path::new(&display_root(&targets)), files),
            skipped: skipped.len(),
            cancelled,
            album_updates,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
#[path = "../../tests/unit/commands/analysis.rs"]
mod tests;
