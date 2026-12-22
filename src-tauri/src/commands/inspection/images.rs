//! Keep inspection PNGs in the source's own spectrogram directory.
use super::{spawn_blocking, Inspection, Response, State};
use crate::commands::spectrograms::output_directory;
use flaccompagnon_core::is_supported_audio;
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};
use tauri::ipc::{InvokeBody, Request};

const LIMIT: u64 = 64 * 1024 * 1024;
const SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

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
    if !simple(prefix) {
        return Err("Invalid file prefix".into());
    }
    matching_images(path, Some(&format!("{prefix}_")))
}

fn matching_images(path: &Path, version_prefix: Option<&str>) -> Result<Vec<String>, String> {
    let folder = parent(path)?.join("spectrograms");
    if !folder.symlink_metadata().is_ok_and(|m| m.is_dir()) {
        return Ok(vec![]);
    }
    let legacy = path
        .with_extension("png")
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_owned();
    let mut files = vec![];
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !(name.eq_ignore_ascii_case(&legacy)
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

pub(super) fn opening_views(path: &Path, prefix: &str, fast: bool) -> (Option<Vec<String>>, bool) {
    let views = candidates(path, prefix).ok();
    // The webview validates each image against the open track before display.
    // If none can be displayed, it requests a transform from that session.
    let stream = fast && views.as_ref().is_none_or(Vec::is_empty);
    (views, stream)
}

fn read_image(path: &Path, name: String) -> Result<Vec<u8>, String> {
    let mut bytes = vec![];
    fs::File::open(parent(path)?.join("spectrograms").join(name))
        .and_then(|f| f.take(LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT || !bytes.starts_with(SIGNATURE) {
        return Err("Invalid PNG".into());
    }
    Ok(bytes)
}

/// Read a batch spectrogram by its matching filename without opening a decoder.
#[tauri::command]
pub async fn inspection_thumbnail(path: std::path::PathBuf) -> Result<Response, String> {
    if !path.is_absolute() || !is_supported_audio(&path) {
        return Err("Expected an audio file".into());
    }
    spawn_blocking(move || {
        if !path.is_file() {
            return Ok(Response::new(Vec::new()));
        }
        let bytes = match matching_images(&path, None)?.into_iter().next() {
            Some(name) => read_image(&path, name)?,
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
        read_image(&path, name).map(Response::new)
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
