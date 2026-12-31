//! Finding the files worth analyzing, and analyzing a whole folder of them.

use std::path::{Path, PathBuf};

use crate::pipeline::analyze_file;
use crate::types::{AnalysisError, FileAnalysis, FolderReport, ScanOptions};

/// Audio file extensions FlacCompagnon will attempt to *analyze* — which is
/// not the same as the ones it can currently decode.
///
/// Preview and spectral readers share this admission with the App/CLI. Actual
/// decoding still validates the source signature and its supported profile.
pub const SUPPORTED_EXTENSIONS: &[&str] = &[
    "flac", "wav", "wave", "aif", "aiff", "aifc", "alac", "m4a", "mp4", "caf", "ogg", "oga",
    "opus", "mp3", "aac", "dsf", "dff", "wv", "mpc", "mp+", "mpp", "ape", "iso",
];

/// Subfolder names used for generated spectrograms. Files inside one are skipped
/// so a second scan doesn't try to analyze the app's own PNG output — and, more
/// to the point, so re-scanning a folder never grows the file list.
///
/// Two names, because only the first is written any more: `spectres` was the
/// original (French) name, and libraries scanned before the rename still hold
/// those folders. Dropping it from this list would not corrupt anything, but
/// it would silently change the behaviour of every folder a long-time user
/// already has — the kind of regression nobody thinks to test for.
const GENERATED_DIRS: [&str; 2] = ["spectrograms", "spectres"];

/// Whether a directory name is used for generated spectrograms.
pub fn is_generated_spectrogram_dir(name: &std::ffi::OsStr) -> bool {
    GENERATED_DIRS.iter().any(|generated| name == *generated)
}

/// Returns `true` if `path` has an extension FlacCompagnon knows how to decode.
///
/// The extension check is case-insensitive and excludes AppleDouble `._` sidecars.
/// The *real* container is identified later from the file's magic bytes (which is how a
/// WAV renamed to `.flac` gets flagged).
///
/// ```
/// use std::path::Path;
/// use flaccompagnon_core::is_supported_audio;
///
/// assert!(is_supported_audio(Path::new("song.flac")));
/// assert!(is_supported_audio(Path::new("song.FLAC")));   // case-insensitive
/// assert!(is_supported_audio(Path::new("album.dsf")));   // DSD
/// assert!(!is_supported_audio(Path::new("cover.jpg")));
/// assert!(!is_supported_audio(Path::new("README")));     // no extension
/// ```
pub fn is_supported_audio(path: &Path) -> bool {
    if path
        .file_name()
        .is_some_and(|name| name.as_encoded_bytes().starts_with(b"._"))
    {
        return false;
    }
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            SUPPORTED_EXTENSIONS
                .iter()
                .any(|known| e.eq_ignore_ascii_case(known))
        })
        .unwrap_or(false)
}

/// List every supported audio file under `root`, sorted, skipping any file that
/// lives inside a generated spectrogram subfolder (see `GENERATED_DIRS`).
pub fn list_audio_files(root: &Path, recursive: bool) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    let _ = append_audio_files(root, recursive, &|| false, &mut paths);
    paths.sort();
    paths
}

fn append_audio_files(
    root: &Path,
    recursive: bool,
    cancelled: &dyn Fn() -> bool,
    paths: &mut Vec<PathBuf>,
) -> Option<()> {
    let depth = if recursive { usize::MAX } else { 1 };
    let mut entries = walkdir::WalkDir::new(root).max_depth(depth).into_iter();
    while !cancelled() {
        let Some(result) = entries.next() else {
            return Some(());
        };
        // One unreadable folder must not cost the user the rest of their library.
        let Ok(entry) = result else { continue };
        if entry.depth() != 0
            && entry.file_type().is_dir()
            && is_generated_spectrogram_dir(entry.file_name())
        {
            entries.skip_current_dir();
            continue;
        }
        // WalkDir has already obtained this type. Only symlink targets need
        // another metadata lookup to preserve the accepted-file behavior.
        if (entry.file_type().is_file()
            || (entry.file_type().is_symlink() && entry.path().is_file()))
            && is_supported_audio(entry.path())
        {
            paths.push(entry.into_path());
        }
    }
    None
}

/// Expand files and folders into one sorted, deduplicated list of supported audio.
pub fn gather_targets(targets: &[String], recursive: bool) -> Vec<PathBuf> {
    gather_targets_cancellable(targets, recursive, &|| false).unwrap_or_default()
}

/// Expand scan targets, discarding the partial listing if discovery is cancelled.
pub fn gather_targets_cancellable(
    targets: &[String],
    recursive: bool,
    cancelled: &dyn Fn() -> bool,
) -> Option<Vec<PathBuf>> {
    let mut paths = Vec::new();
    for target in targets {
        if cancelled() {
            return None;
        }
        let path = Path::new(target);
        if path.is_file() {
            if is_supported_audio(path) {
                paths.push(path.to_path_buf());
            }
        } else if path.is_dir() {
            append_audio_files(path, recursive, cancelled, &mut paths)?;
        }
    }
    paths.sort();
    paths.dedup();
    (!cancelled()).then_some(paths)
}

/// Filesystem modification time as a Unix second and its subsecond portion.
pub fn source_modified_time(metadata: &std::fs::Metadata) -> Option<(i64, u32)> {
    let elapsed = metadata
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    Some((
        i64::try_from(elapsed.as_secs()).ok()?,
        elapsed.subsec_nanos(),
    ))
}

/// Check whether a cached analysis identifies the current regular file.
///
/// Reports that stored only whole seconds cannot distinguish same-size edits
/// within that second.
pub fn matches_source_metadata(
    metadata: &std::fs::Metadata,
    size_bytes: u64,
    modified: Option<(i64, u32)>,
) -> bool {
    metadata.is_file()
        && metadata.len() == size_bytes
        && modified.is_some_and(|expected| source_modified_time(metadata) == Some(expected))
}

/// Report root for a folder or the first individual file's parent.
pub fn display_root(targets: &[String]) -> String {
    let Some(first) = targets.first() else {
        return String::new();
    };
    let path = Path::new(first);
    let root = if path.is_dir() {
        path
    } else {
        path.parent().unwrap_or(path)
    };
    root.to_string_lossy().to_string()
}

/// Assemble files already analyzed by any client into a standard report.
pub fn folder_report(root: &Path, files: Vec<FileAnalysis>) -> FolderReport {
    let has_flac = files.iter().any(|file| file.flac_md5.is_some());
    FolderReport {
        root: root.to_string_lossy().to_string(),
        files,
        has_flac,
    }
}

/// Analyze every supported audio file under `root`.
pub fn analyze_folder(root: &Path, opts: &ScanOptions) -> Result<FolderReport, AnalysisError> {
    let paths = list_audio_files(root, opts.recursive);
    let mut files = crate::parallel::ANALYSIS.map_completed(
        &paths,
        || false,
        |p| Some(analyze_file(p, opts)),
        |_, _| {},
    );
    crate::album_loudness::analyze(&mut files, &|| false)
        .map_err(|error| AnalysisError::Io(std::io::Error::other(error)))?;
    Ok(folder_report(root, files))
}

#[cfg(test)]
#[path = "../tests/unit/scan.rs"]
mod tests;
