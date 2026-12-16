//! Running the detector over a set of dropped or selected targets.
//!
//! Analysis never modifies the files it scans — they are opened read-only, in
//! `core`, and nothing here writes anything.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use flaccompagnon_core::{
    self as core, album_loudness, analysis::lossy::supports_bandwidth_check, FileAnalysis,
    FolderReport, ScanOptions,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{ipc::Channel, AppHandle, Emitter};

use super::batch::{display_root, parallel_map_completed, start_batch, Progress};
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
    format: String,
    codec: Option<String>,
    channels: usize,
    declared_bits: Option<u32>,
    decoder_provenance: Option<String>,
    #[serde(default)]
    lossy_bandwidth_checked: bool,
    album_eligible: bool,
    has_album_evidence: bool,
    album_evidence_paths: Option<Vec<PathBuf>>,
}

impl ListedEvidence {
    fn is_current(&self, path: &Path) -> bool {
        !self.analysis_failed
            && core::provenance::decoder_is_current(
                &self.format,
                self.codec.as_deref(),
                self.channels,
                self.declared_bits,
                self.decoder_provenance.as_deref(),
            )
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

/// Completed track results and album evidence invalidated by this scan.
#[derive(Serialize)]
pub struct AnalysisPreview {
    report: FolderReport,
    album_updates: HashMap<String, Option<Value>>,
}

/// Updates sent to the frontend that owns this analysis request.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AnalysisUpdate {
    TracksReady(AnalysisPreview),
    AlbumProgress {
        position: usize,
        total: usize,
        album: String,
    },
    Finalizing,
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

#[derive(Default)]
struct AlbumWork<'a> {
    members: BTreeMap<PathBuf, bool>,
    previous: Vec<(&'a Path, &'a ListedEvidence)>,
    changed: bool,
}

impl AlbumWork<'_> {
    fn can_measure(&self) -> bool {
        self.members.values().all(|eligible| *eligible)
    }
}

fn update_album_loudness(
    fresh: &mut [FileAnalysis],
    listed: &HashMap<PathBuf, ListedEvidence>,
    skipped: &[PathBuf],
    cancelled: &dyn Fn() -> bool,
    tracks_ready: impl FnOnce(&[FileAnalysis], &HashMap<String, Option<Value>>),
    mut measuring_album: impl FnMut(usize, usize, &Path),
) -> HashMap<String, Option<Value>> {
    let mut albums = BTreeMap::<PathBuf, AlbumWork>::new();
    let mut fresh_rows = HashMap::new();
    for (index, file) in fresh.iter().enumerate() {
        let path = PathBuf::from(&file.path);
        let album = albums
            .entry(album_loudness::album_folder(&path))
            .or_default();
        album
            .members
            .insert(path.clone(), album_loudness::can_measure(file));
        album.changed = true;
        fresh_rows.insert(path, index);
    }

    // A previous scan may have been interrupted before the album pass.
    if !cancelled() {
        for path in skipped {
            albums
                .entry(album_loudness::album_folder(path))
                .or_default();
        }
    }
    let mut updates = HashMap::new();
    if albums.is_empty() {
        return updates;
    }

    for (path, evidence) in listed {
        if fresh_rows.contains_key(path) {
            continue;
        }
        if let Some(album) = albums.get_mut(&album_loudness::album_folder(path)) {
            album.members.insert(path.clone(), evidence.album_eligible);
            if evidence.has_album_evidence {
                album.previous.push((path, evidence));
            }
        }
    }
    let pending = albums
        .into_iter()
        .filter(|(_, album)| album.changed || (!cancelled() && !has_matching_album_proof(album)))
        .collect::<Vec<_>>();
    // Expire old evidence before the track preview so a changed album cannot
    // retain its previous proof if the measurement is later interrupted.
    for (_, album) in &pending {
        for (path, _) in &album.previous {
            updates.insert(path.to_string_lossy().into_owned(), None);
        }
    }
    let measurable = pending
        .iter()
        .filter(|(_, album)| album.can_measure())
        .count();
    if (!fresh.is_empty() || measurable != 0) && !cancelled() {
        tracks_ready(fresh, &updates);
    }
    for (index, (folder, album)) in pending
        .into_iter()
        .filter(|(_, album)| album.can_measure())
        .enumerate()
    {
        if cancelled() {
            break;
        }
        measuring_album(index + 1, measurable, &folder);
        let paths = album.members.into_keys().collect::<Vec<_>>();
        let Ok(proof) = album_loudness::measure(&paths, [], cancelled) else {
            continue;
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

fn has_matching_album_proof(album: &AlbumWork<'_>) -> bool {
    if !album.can_measure() {
        return false;
    }
    let [(_, evidence)] = album.previous.as_slice() else {
        return false;
    };
    evidence.album_evidence_paths.as_ref().is_some_and(|paths| {
        paths.len() == album.members.len()
            && paths
                .iter()
                .collect::<BTreeSet<_>>()
                .into_iter()
                .eq(album.members.keys())
    })
}

/// Analyze new or changed audio files from the dropped or selected targets.
/// A cancelled scan returns its completed tracks. Analysis writes no files.
#[tauri::command]
pub async fn analyze_paths(
    app: AppHandle,
    targets: Vec<String>,
    listed: Vec<ListedTrack>,
    on_update: Channel<AnalysisUpdate>,
) -> Result<AnalysisBatch, String> {
    if targets.is_empty() {
        return Err("Nothing to analyze.".to_string());
    }
    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        let cancelled = || batch.cancelled();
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
        let root = display_root(&targets);
        let album_updates = update_album_loudness(
            &mut files,
            &listed,
            &skipped,
            &cancelled,
            |tracks, updates| {
                let _ = on_update.send(AnalysisUpdate::TracksReady(AnalysisPreview {
                    report: core::folder_report(Path::new(&root), tracks.to_vec()),
                    album_updates: updates.clone(),
                }));
            },
            |position, total, folder| {
                let _ = on_update.send(AnalysisUpdate::AlbumProgress {
                    position,
                    total,
                    album: file_name(folder),
                });
            },
        );
        let cancelled = cancelled();
        if !cancelled {
            let _ = on_update.send(AnalysisUpdate::Finalizing);
        }
        Ok(AnalysisBatch {
            report: core::folder_report(Path::new(&root), files),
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
