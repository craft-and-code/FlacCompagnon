//! Find batch spectra by their export destination and annotated views by their prefix.

use super::{LIMIT, SPECTROGRAMS};
use flaccompagnon_core::{
    report::open_regular_file,
    spectrogram::{has_png_header, PNG_HEADER_LEN},
};
use flaccompagnon_services::{export_names::portable_file_name_key, spectrogram::output_plan};
use std::{
    ffi::OsStr,
    fs,
    io::Read,
    path::{Path, PathBuf},
};

pub(super) fn parent(path: &Path) -> Result<&Path, String> {
    path.parent()
        .ok_or_else(|| "Audio folder unavailable".into())
}

pub(super) fn simple(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 224
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

pub(super) fn version_prefix(prefix: &str) -> Result<String, String> {
    if simple(prefix) {
        Ok(format!("{prefix}_"))
    } else {
        Err("Invalid file prefix".into())
    }
}

pub(super) fn batch_image_name(path: &Path) -> String {
    output_plan(&[path.into()], &|| false)
        .pop()
        .map_or_else(String::new, |(_, name)| name)
}

pub(super) fn matches_batch(name: &str, expected: &str) -> bool {
    portable_file_name_key(OsStr::new(name)) == portable_file_name_key(OsStr::new(expected))
}

pub(super) fn image_directory(path: &Path, directory: &str) -> Option<PathBuf> {
    let folder = path.parent()?.join(directory);
    folder
        .symlink_metadata()
        .is_ok_and(|metadata| metadata.is_dir())
        .then_some(folder)
}

fn readable_png_header(path: &Path) -> bool {
    let mut header = [0; PNG_HEADER_LEN];
    open_regular_file(path)
        .and_then(|mut file| file.read_exact(&mut header))
        .is_ok()
        && has_png_header(&header)
}

pub(super) fn matching_images(
    path: &Path,
    prefix: Option<&str>,
    directory: &str,
    batch_name: &str,
) -> Result<Vec<String>, String> {
    let Some(folder) = image_directory(path, directory) else {
        return Ok(vec![]);
    };
    let mut files = vec![];
    let mut batch = None;
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let is_batch = matches_batch(&name, batch_name);
        if !(is_batch
            || prefix.is_some_and(|prefix| name.starts_with(prefix) && name.ends_with(".png")))
        {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = path.symlink_metadata() else {
            continue;
        };
        if meta.is_file() && meta.len() <= LIMIT {
            let modified = meta.modified().ok();
            if is_batch {
                // On a case-sensitive filesystem aliases can coexist with the actual export.
                let candidate = (name == batch_name, modified, name);
                if batch.as_ref().is_none_or(|previous| &candidate > previous)
                    && readable_png_header(&path)
                {
                    batch = Some(candidate);
                }
            } else if readable_png_header(&path) {
                files.push((modified, name));
            }
        }
    }
    files.extend(batch.map(|(_, modified, name)| (modified, name)));
    files.sort_unstable_by(|a, b| b.cmp(a));
    Ok(files.into_iter().map(|(_, name)| name).collect())
}

pub(super) fn candidates(
    path: &Path,
    prefix: &str,
    batch_name: &str,
) -> Result<Vec<String>, String> {
    matching_images(
        path,
        Some(&version_prefix(prefix)?),
        SPECTROGRAMS,
        batch_name,
    )
}
