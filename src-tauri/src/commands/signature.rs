//! Add the MD5 signature to FLAC files whose encoder left it out (Tools menu).
//! The work and its safety checks live in `services::flac_signature`; this only
//! walks the list, reports progress and gathers the outcome.

use std::path::PathBuf;

use flaccompagnon_services::flac_signature::{add_missing_md5, SignError, SignOutcome};
use serde::Serialize;
use tauri::ipc::Channel;

use super::{batch::start_batch, file_name};

#[derive(Serialize)]
pub struct SignProgress {
    position: usize,
    total: usize,
    file: String,
}

#[derive(Default, Serialize)]
pub struct SignBatch {
    /// Files that now carry a verified signature.
    signed: Vec<String>,
    already_signed: usize,
    errors: Vec<String>,
    cancelled: bool,
}

/// Sign each listed FLAC that has no MD5; files that have one are left alone.
#[tauri::command]
pub async fn add_flac_md5(
    paths: Vec<PathBuf>,
    on_progress: Channel<SignProgress>,
) -> Result<SignBatch, String> {
    let batch = start_batch()?;
    tauri::async_runtime::spawn_blocking(move || {
        let cancelled = || batch.cancelled();
        let mut result = SignBatch::default();
        let total = paths.len();
        for (index, path) in paths.iter().enumerate() {
            if cancelled() {
                result.cancelled = true;
                break;
            }
            let _ = on_progress.send(SignProgress {
                position: index + 1,
                total,
                file: file_name(path),
            });
            match add_missing_md5(path, &cancelled) {
                Ok(SignOutcome::Signed) => result.signed.push(path.display().to_string()),
                Ok(SignOutcome::AlreadySigned) => result.already_signed += 1,
                Err(SignError::Cancelled) => result.cancelled = true,
                Err(error) => result.errors.push(format!("{}: {error}", file_name(path))),
            }
        }
        result
    })
    .await
    .map_err(|error| error.to_string())
}
