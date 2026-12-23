//! Keep inspection PNGs in the source's own spectrogram directory.
use super::{spawn_blocking, Inspection, Response, State};
use flaccompagnon_core::{hash::file_digest, is_supported_audio};
use flaccompagnon_services::spectrogram::output_directory;
use serde::Serialize;
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::ipc::{InvokeBody, Request};

const LIMIT: u64 = 64 * 1024 * 1024;
const SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
const SPECTROGRAMS: &str = "spectrograms";
const LEGACY_SPECTRA: &str = "spectres";

fn parent(path: &Path) -> Result<&Path, String> {
    path.parent()
        .ok_or_else(|| "Audio folder unavailable".into())
}

fn simple(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 224
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

fn candidates(path: &Path, prefix: &str) -> Result<Vec<String>, String> {
    matching_images(path, Some(&version_prefix(prefix)?), SPECTROGRAMS)
}

fn version_prefix(prefix: &str) -> Result<String, String> {
    if simple(prefix) {
        Ok(format!("{prefix}_"))
    } else {
        Err("Invalid file prefix".into())
    }
}

fn matching_images(
    path: &Path,
    version_prefix: Option<&str>,
    directory: &str,
) -> Result<Vec<String>, String> {
    let folder = parent(path)?.join(directory);
    if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        return Ok(vec![]);
    }
    let batch_name = batch_image_name(path);
    let mut files = vec![];
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !(name.eq_ignore_ascii_case(&batch_name)
            || version_prefix
                .is_some_and(|prefix| name.starts_with(prefix) && name.ends_with(".png")))
        {
            continue;
        }
        let Ok(meta) = entry.path().symlink_metadata() else {
            continue;
        };
        if meta.is_file() && meta.len() <= LIMIT {
            files.push((meta.modified().ok(), name))
        }
    }
    files.sort_unstable_by(|a, b| b.cmp(a));
    Ok(files.into_iter().map(|(_, n)| n).collect())
}

fn batch_image_name(path: &Path) -> String {
    path.with_extension("png")
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_owned()
}

pub(super) fn opening_views(path: &Path, prefix: &str, fast: bool) -> (Option<Vec<String>>, bool) {
    let views = candidates(path, prefix).ok();
    // The webview validates each image against the open track before display.
    // If none can be displayed, it requests a transform from that session.
    let stream = fast && views.as_ref().is_none_or(Vec::is_empty);
    (views, stream)
}

fn read_image(path: &Path, directory: &str, name: &str) -> Result<Vec<u8>, String> {
    let mut bytes = vec![];
    fs::File::open(parent(path)?.join(directory).join(name))
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT || !bytes.starts_with(SIGNATURE) {
        return Err("Invalid PNG".into());
    }
    Ok(bytes)
}

/// Read a batch spectrogram by its matching filename without opening a decoder.
#[tauri::command]
pub async fn inspection_thumbnail(
    path: PathBuf,
    legacy_folder: Option<bool>,
) -> Result<Response, String> {
    check_audio(&path)?;
    spawn_blocking(move || {
        if !path.is_file() {
            return Ok(Response::new(Vec::new()));
        }
        let directory = if legacy_folder == Some(true) {
            LEGACY_SPECTRA
        } else {
            SPECTROGRAMS
        };
        let bytes = match matching_images(&path, None, directory)?.into_iter().next() {
            Some(name) => read_image(&path, directory, &name)?,
            None => Vec::new(),
        };
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Only return bounded, regular PNG files from the inspected folder.
#[tauri::command]
pub async fn inspection_image(
    state: State<'_, Inspection>,
    id: u64,
    name: String,
    prefix: String,
) -> Result<Response, String> {
    let path = state.session(id)?.path;
    spawn_blocking(move || {
        if !candidates(&path, &prefix)?.contains(&name) {
            return Err("Unknown inspection image".into());
        }
        read_image(&path, SPECTROGRAMS, &name).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn check_audio(path: &Path) -> Result<(), String> {
    if path.is_absolute() && is_supported_audio(path) {
        Ok(())
    } else {
        Err("Expected an audio file".into())
    }
}

/// A candidate PNG in a directory next to the track.
#[derive(Serialize)]
pub struct SavedInspectionImage {
    folder: &'static str,
    name: String,
}

/// The hash verifies an annotated PNG's association without decoding the track.
#[derive(Serialize)]
pub struct SavedInspectionImages {
    images: Vec<SavedInspectionImage>,
    digest: Option<String>,
}

fn associated_images(path: &Path, prefix: &str) -> Result<Vec<SavedInspectionImage>, String> {
    let prefix = version_prefix(prefix)?;
    let mut images = Vec::new();
    for folder in [SPECTROGRAMS, LEGACY_SPECTRA] {
        images.extend(
            matching_images(path, Some(&prefix), folder)?
                .into_iter()
                .map(|name| SavedInspectionImage { folder, name }),
        );
    }
    Ok(images)
}

/// List both batch exports and numbered inspection views for a read-only gallery.
#[tauri::command]
pub async fn inspection_saved_images(
    path: PathBuf,
    prefix: String,
) -> Result<SavedInspectionImages, String> {
    check_audio(&path)?;
    spawn_blocking(move || {
        let images = associated_images(&path, &prefix)?;
        let batch_name = batch_image_name(&path);
        let digest = if images
            .iter()
            .any(|image| !image.name.eq_ignore_ascii_case(&batch_name))
        {
            file_digest(&path).ok().map(|value| value.sha256)
        } else {
            None
        };
        Ok(SavedInspectionImages { images, digest })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Read a gallery image without creating or changing the live inspection.
#[tauri::command]
pub async fn inspection_saved_image(
    path: PathBuf,
    prefix: String,
    folder: String,
    name: String,
) -> Result<Response, String> {
    check_audio(&path)?;
    spawn_blocking(move || {
        let found = associated_images(&path, &prefix)?
            .into_iter()
            .find(|image| image.name == name && image.folder == folder)
            .ok_or("Unknown inspection image")?;
        read_image(&path, found.folder, &found.name).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn save(path: &Path, stem: &str, bytes: &[u8]) -> Result<String, String> {
    if !simple(stem) || !bytes.starts_with(SIGNATURE) || bytes.len() as u64 > LIMIT {
        return Err("Invalid view".into());
    }
    let dir = output_directory(parent(path)?).map_err(|e| e.to_string())?;
    for n in 1..=99999 {
        let name = format!("{stem}_v{n:02}.png");
        let target = dir.join(&name);
        match fs::File::create_new(&target) {
            Ok(mut file) => {
                file.write_all(bytes)
                    .and_then(|_| file.sync_all())
                    .map_err(|e| e.to_string())?;
                return Ok(name);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Too many saved views".into())
}

/// Save an annotated raster. Raw bytes avoid a large JSON array on the webview thread.
#[tauri::command]
pub async fn save_inspection(
    state: State<'_, Inspection>,
    request: Request<'_>,
) -> Result<String, String> {
    let header = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .ok_or("Missing inspection header")
    };
    let id = header("x-inspection-id")?
        .parse()
        .map_err(|_| "Invalid inspection")?;
    let path = state.session(id)?.path;
    let stem = header("x-inspection-stem")?.to_owned();
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected PNG bytes".into());
    };
    let bytes = bytes.clone();
    spawn_blocking(move || save(&path, &stem, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "../../../tests/unit/commands/inspection_images.rs"]
mod tests;
