//! Keep inspection PNGs in the source's own spectrogram directory.
use super::{spawn_blocking, Inspection, Response, State};
use catalogue::{
    batch_image_name, candidates, image_directory, matches_batch, matching_images, parent, simple,
    version_prefix,
};
use flaccompagnon_core::{
    hash::file_digest,
    inspection::SOURCE_CHANGED,
    is_supported_audio,
    report::{open_regular_file, write_new_atomic_bytes},
    spectrogram::has_png_header,
};
use flaccompagnon_services::spectrogram::output_directory;
use serde::Serialize;
use std::{
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};
use tauri::ipc::{InvokeBody, Request};

mod catalogue;

const LIMIT: u64 = 64 * 1024 * 1024;
const SPECTROGRAMS: &str = "spectrograms";
const LEGACY_SPECTRA: &str = "spectres";

pub(super) fn opening_views(
    path: &Path,
    prefix: &str,
    prefer_saved: bool,
) -> (Option<Vec<String>>, bool) {
    if image_directory(path, SPECTROGRAMS).is_none() {
        return (Some(vec![]), true);
    }
    let batch_name = batch_image_name(path);
    let views = candidates(path, prefix, &batch_name).ok();
    // The webview validates each image against the open track before display.
    // If none can be displayed, it requests a transform from that session.
    let stream = !prefer_saved || views.as_ref().is_none_or(Vec::is_empty);
    let annotated = views.map(|views| {
        views
            .into_iter()
            .filter(|name| !matches_batch(name, &batch_name))
            .collect()
    });
    (annotated, stream)
}

fn read_image(path: &Path, directory: &str, name: &str) -> Result<Vec<u8>, String> {
    let mut bytes = vec![];
    open_regular_file(&parent(path)?.join(directory).join(name))
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT || !has_png_header(&bytes) {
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
        let directory = if legacy_folder == Some(true) {
            LEGACY_SPECTRA
        } else {
            SPECTROGRAMS
        };
        if !path.is_file() || image_directory(&path, directory).is_none() {
            return Ok(Response::new(Vec::new()));
        }
        let bytes = match matching_images(&path, None, directory, &batch_image_name(&path))?
            .into_iter()
            .next()
        {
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
        if !candidates(&path, &prefix, &batch_image_name(&path))?.contains(&name) {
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
#[serde(rename_all = "camelCase")]
pub struct SavedInspectionImages {
    images: Vec<SavedInspectionImage>,
    digest: Option<String>,
    batch_name: String,
}

fn associated_images(
    path: &Path,
    prefix: &str,
    batch_name: &str,
) -> Result<Vec<SavedInspectionImage>, String> {
    let prefix = version_prefix(prefix)?;
    let mut images = Vec::new();
    for folder in [SPECTROGRAMS, LEGACY_SPECTRA] {
        images.extend(
            matching_images(path, Some(&prefix), folder, batch_name)?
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
        if [SPECTROGRAMS, LEGACY_SPECTRA]
            .iter()
            .all(|folder| image_directory(&path, folder).is_none())
        {
            return Ok(SavedInspectionImages {
                images: vec![],
                digest: None,
                batch_name: String::new(),
            });
        }
        let batch_name = batch_image_name(&path);
        let images = associated_images(&path, &prefix, &batch_name)?;
        let digest = if images
            .iter()
            .any(|image| !matches_batch(&image.name, &batch_name))
        {
            file_digest(&path).ok().map(|value| value.sha256)
        } else {
            None
        };
        Ok(SavedInspectionImages {
            images,
            digest,
            batch_name,
        })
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
        let found = associated_images(&path, &prefix, &batch_image_name(&path))?
            .into_iter()
            .find(|image| image.name == name && image.folder == folder)
            .ok_or("Unknown inspection image")?;
        read_image(&path, found.folder, &found.name).map(Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn save(
    path: &Path,
    stem: &str,
    bytes: &[u8],
    cancelled: &dyn Fn() -> bool,
) -> Result<String, String> {
    if !simple(stem) || bytes.len() as u64 > LIMIT || !has_png_header(bytes) {
        return Err("Invalid view".into());
    }
    let dir = output_directory(parent(path)?).map_err(|e| e.to_string())?;
    for n in 1..=99999 {
        let name = format!("{stem}_v{n:02}.png");
        let target = dir.join(&name);
        if target.symlink_metadata().is_ok() {
            continue;
        }
        match write_new_atomic_bytes(&target, bytes, cancelled) {
            Ok(()) => return Ok(name),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) if e.kind() == ErrorKind::Interrupted && cancelled() => {
                return Err(SOURCE_CHANGED.into());
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Too many saved views".into())
}

fn save_verified_view(
    session: &super::sessions::Session,
    stem: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let source = session.verified_source()?;
    save(&session.path, stem, bytes, &|| {
        session.stale() || source.check().is_err()
    })
}

/// Save an annotated raster for the matching audio source, passing raw PNG bytes.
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
    let session = state.session(id)?;
    let stem = header("x-inspection-stem")?.to_owned();
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected PNG bytes".into());
    };
    let bytes = bytes.clone();
    spawn_blocking(move || save_verified_view(&session, &stem, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "../../../tests/unit/commands/inspection_images.rs"]
mod tests;
