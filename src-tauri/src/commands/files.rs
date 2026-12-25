//! Handing a path to the OS file browser.
//!
//! Two commands rather than one, because the platforms distinguish them and
//! so does the UI: revealing *a file* selects it inside its parent folder
//! (the results table's magnifier), while opening *a folder* shows its
//! contents (the folder icon next to the analyzed root path).
//!
//! No shell is ever involved — every path goes through `Command::arg`, so a
//! file name containing quotes, spaces or `;` is just a file name.

use std::path::{Path, PathBuf};
use std::process::Command;

use flaccompagnon_core as core;

/// Reveal a file in the OS file browser (Finder / Explorer / default manager),
/// selecting it when the platform supports it.
#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    // Only reveal paths that actually exist — this avoids handing garbage to
    // the OS file manager, which reports it far less clearly than we can.
    // Absolute paths cannot be interpreted as file-manager options, even if
    // a loaded report contains a relative name beginning with a dash.
    let path = browser_path(&path, "File")?;
    #[cfg(target_os = "macos")]
    {
        spawn(Command::new("open").arg("-R").arg(&path))?;
    }
    #[cfg(target_os = "windows")]
    {
        spawn(Command::new("explorer").arg(format!("/select,{}", path.display())))?;
    }
    #[cfg(target_os = "linux")]
    {
        // No portable "select the file" across Linux file managers; open the
        // containing directory instead.
        let p = path.as_path();
        spawn(Command::new("xdg-open").arg(p.parent().unwrap_or(p)))?;
    }
    Ok(())
}

/// Folders one "Show in Finder" may open at once. A selection spread over a
/// whole library would otherwise fill the screen with windows.
const MAX_REVEAL_FOLDERS: usize = 5;

/// Reveal several files, selecting all of them in one file-browser window per
/// folder (on macOS; elsewhere the first file of each folder).
///
/// Missing files are skipped so one moved track does not block the rest; it
/// is an error only when none of them exist.
#[tauri::command]
pub fn reveal_files(paths: Vec<String>) -> Result<(), String> {
    let targets = reveal_targets(&paths);
    if targets.is_empty() {
        return Err(if paths.len() == 1 {
            "File not found.".to_string()
        } else {
            "None of these files were found.".to_string()
        });
    }
    reveal_all(&targets)
}

/// The existing files to reveal, in order, limited to the first
/// [`MAX_REVEAL_FOLDERS`] distinct folders.
fn reveal_targets(paths: &[String]) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = Vec::new();
    let mut targets: Vec<PathBuf> = Vec::new();
    for path in paths {
        let Ok(path) = browser_path(path, "File") else {
            continue;
        };
        if !path.is_file() || targets.contains(&path) {
            continue;
        }
        let folder = path.parent().map(Path::to_path_buf).unwrap_or_default();
        if !folders.contains(&folder) {
            if folders.len() == MAX_REVEAL_FOLDERS {
                continue;
            }
            folders.push(folder);
        }
        targets.push(path);
    }
    targets
}

#[cfg(target_os = "macos")]
fn reveal_all(targets: &[PathBuf]) -> Result<(), String> {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSArray, NSString, NSURL};
    // Finder's own API: one window per folder with every file selected,
    // which `open -R` cannot do for more than one file.
    let urls: Vec<_> = targets
        .iter()
        .map(|path| NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy())))
        .collect();
    NSWorkspace::sharedWorkspace()
        .activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&urls));
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn reveal_all(targets: &[PathBuf]) -> Result<(), String> {
    let mut seen: Vec<&Path> = Vec::new();
    for path in targets {
        let folder = path.parent().unwrap_or(path);
        if !seen.contains(&folder) {
            seen.push(folder);
            reveal_in_folder(path.to_string_lossy().into_owned())?;
        }
    }
    Ok(())
}

/// Open a folder in the OS file browser, showing *its* contents — unlike
/// [`reveal_in_folder`], which selects a file within its *parent*.
#[tauri::command]
pub fn open_folder(path: String) -> Result<(), String> {
    let path = browser_path(&path, "Folder")?;
    if !path.is_dir() {
        return Err("Folder not found.".to_string());
    }
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    #[cfg(target_os = "windows")]
    let mut cmd = Command::new("explorer");
    #[cfg(target_os = "linux")]
    let mut cmd = Command::new("xdg-open");

    spawn(cmd.arg(&path))
}

/// Expand files and folders into a list for editing tags or converting audio.
#[tauri::command]
pub async fn open_audio_paths(targets: Vec<String>) -> Result<core::FolderReport, String> {
    tauri::async_runtime::spawn_blocking(move || list_audio_paths(&targets))
        .await
        .map_err(|error| error.to_string())?
}

fn list_audio_paths(targets: &[String]) -> Result<core::FolderReport, String> {
    let paths = core::gather_targets(targets, true);
    if paths.is_empty() {
        return Err("No supported audio files found.".into());
    }
    let files = paths
        .iter()
        .map(|path| core::pipeline::list_file(path))
        .collect();
    Ok(core::folder_report(
        Path::new(&core::display_root(targets)),
        files,
    ))
}

fn browser_path(path: &str, kind: &str) -> Result<PathBuf, String> {
    std::fs::canonicalize(path).map_err(|_| format!("{kind} not found."))
}

/// Launch `cmd` and forget about it: these open a GUI application, so waiting
/// for it to exit would block until the user closes their file manager.
fn spawn(cmd: &mut Command) -> Result<(), String> {
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Which of `paths` no longer exist on disk.
///
/// Returns only the missing ones rather than a parallel array of booleans:
/// the answer is almost always empty, and an empty vector says "nothing to
/// worry about" without the caller having to zip anything back together.
///
/// A `metadata` call per path and nothing else — no decoding, no analysis.
/// This is what backs the results table's refresh button and the automatic
/// check after a saved `.json` report is reloaded, where the paths in the
/// report may point at files that have since been moved, renamed or deleted.
///
/// A path that exists but is now a *directory* counts as missing: whatever is
/// there, it is no longer the track the report describes.
#[tauri::command]
pub async fn missing_paths(paths: Vec<String>) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || find_missing_paths(paths))
        .await
        .map_err(|error| error.to_string())
}

fn find_missing_paths(paths: Vec<String>) -> Vec<String> {
    paths
        .into_iter()
        .filter(|p| !Path::new(p).is_file())
        .collect()
}

#[cfg(test)]
#[path = "../../tests/unit/commands/files.rs"]
mod tests;

/// Find where the missing files went, under the folder the user picked.
///
/// Thin, as commands should be: walk `root` for supported audio, hand the
/// candidates to [`flaccompagnon_services::match_moved_files`] — which holds the matching rules
/// and their tests — and pass the answer back. Nothing is written; the caller
/// decides what to do with the pairs, and the user still has to save the
/// report for the new paths to outlive the session.
#[tauri::command]
pub async fn relocate_paths(
    missing: Vec<String>,
    root: String,
) -> Result<Vec<flaccompagnon_services::Relocation>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let candidates = core::list_audio_files(Path::new(&root), true);
        let still_missing = find_missing_paths(missing);
        flaccompagnon_services::match_moved_files(&still_missing, &candidates)
    })
    .await
    .map_err(|error| error.to_string())
}
