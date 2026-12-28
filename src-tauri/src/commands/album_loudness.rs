//! Measure an explicit set of album folders using the shared listening-PCM meter.

use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
};

use flaccompagnon_core::{album_loudness, FileAnalysis};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::Channel;

use super::{
    analysis::{ListedEvidence, ListedTrack},
    batch::start_batch,
    file_name,
};

/// A listed track and any album proof stored on its row.
#[derive(Deserialize)]
pub struct AlbumTrack {
    #[serde(flatten)]
    listed: ListedTrack,
    album_loudness: Option<Value>,
}

#[derive(Serialize)]
pub struct AlbumProgress {
    position: usize,
    total: usize,
    album: String,
}

#[derive(Default, Serialize)]
pub struct AlbumBatch {
    album_updates: HashMap<String, Option<Value>>,
    measured: usize,
    errors: Vec<String>,
    cancelled: bool,
}

/// Measure albums represented by selected rows, or all listed albums if no rows are selected.
#[tauri::command]
pub async fn measure_album_loudness(
    listed: Vec<AlbumTrack>,
    selected: Vec<PathBuf>,
    on_progress: Channel<AlbumProgress>,
) -> Result<AlbumBatch, String> {
    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        measure_listed_albums(listed, &selected, &|| batch.cancelled(), |progress| {
            let _ = on_progress.send(progress);
        })
    })
    .await
    .map_err(|error| error.to_string())
}

fn measure_listed_albums(
    listed: Vec<AlbumTrack>,
    selected: &[PathBuf],
    cancelled: &dyn Fn() -> bool,
    mut progress: impl FnMut(AlbumProgress),
) -> AlbumBatch {
    let selected: HashSet<_> = selected.iter().map(PathBuf::as_path).collect();
    let mut albums = BTreeMap::<PathBuf, BTreeMap<PathBuf, AlbumTrack>>::new();
    for track in listed {
        if cancelled() {
            return AlbumBatch {
                cancelled: true,
                ..Default::default()
            };
        }
        let path = &track.listed.path;
        albums
            .entry(album_loudness::album_folder(path))
            .or_default()
            .insert(path.clone(), track);
    }
    if !selected.is_empty() {
        albums.retain(|_, tracks| tracks.keys().any(|path| selected.contains(path.as_path())));
    }

    let total = albums.len();
    let mut result = AlbumBatch::default();
    for (index, (folder, tracks)) in albums.into_iter().enumerate() {
        if cancelled() {
            break;
        }
        progress(AlbumProgress {
            position: index + 1,
            total,
            album: file_name(&folder),
        });
        match measure_album(&tracks, cancelled) {
            Ok(proof) => {
                let Some(first) = tracks.keys().next() else {
                    continue;
                };
                for (path, track) in &tracks {
                    if track.album_loudness.is_some() {
                        result.album_updates.insert(track_key(path), None);
                    }
                }
                result.album_updates.insert(track_key(first), Some(proof));
                result.measured += 1;
            }
            Err(_) if cancelled() => break,
            Err(error) => result
                .errors
                .push(format!("{} — {error}", folder.display())),
        }
    }
    result.cancelled = cancelled();
    result
}

fn measure_album(
    tracks: &BTreeMap<PathBuf, AlbumTrack>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Value, String> {
    let check_tracks = || {
        for (path, track) in tracks {
            if cancelled() {
                return Err("Album loudness cancelled.".into());
            }
            let evidence = &track.listed.evidence;
            evidence
                .check_album_track()
                .map_err(|reason| format!("{} — {reason}", file_name(path)))?;
            if !evidence.is_current(path) {
                return Err(format!(
                    "Add {} again before measuring the album.",
                    file_name(path)
                ));
            }
        }
        Ok(())
    };
    check_tracks()?;
    let paths = tracks.keys().cloned().collect::<Vec<_>>();
    let existing = tracks
        .values()
        .filter_map(|track| track.album_loudness.as_ref());
    let proof = album_loudness::measure(&paths, existing, cancelled)?;
    if proof["complete"].as_bool() == Some(false) {
        return Err(proof["error"]
            .as_str()
            .unwrap_or("Album loudness unavailable.")
            .into());
    }
    check_tracks()?;
    Ok(proof)
}

fn track_key(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// A refresh may fill in new checks for the same source. Only changed or new
/// sources can invalidate a previously measured album programme.
pub(super) fn changed_album_sources(
    fresh: &[FileAnalysis],
    listed: &HashMap<PathBuf, ListedEvidence>,
) -> Vec<String> {
    fresh
        .iter()
        .filter(|file| {
            !listed
                .get(Path::new(&file.path))
                .is_some_and(|previous| previous.matches_album_source(file))
        })
        .map(|file| file.path.clone())
        .collect()
}

pub(super) fn invalidate_album_evidence(
    changed_paths: &[String],
    listed: &HashMap<PathBuf, ListedEvidence>,
) -> HashMap<String, Option<Value>> {
    let changed_albums: HashSet<_> = changed_paths
        .iter()
        .map(|path| album_loudness::album_folder(Path::new(path)))
        .collect();
    if changed_albums.is_empty() {
        return HashMap::new();
    }
    listed
        .iter()
        .filter(|(path, track)| {
            track.has_album_evidence && changed_albums.contains(&album_loudness::album_folder(path))
        })
        .map(|(path, _)| (track_key(path), None))
        .collect()
}

#[cfg(test)]
#[path = "../../tests/unit/commands/album_loudness.rs"]
mod tests;
