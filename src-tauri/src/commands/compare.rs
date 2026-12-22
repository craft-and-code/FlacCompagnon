//! A/B comparison of two listed files: decode both and compare their audio
//! sample by sample (`core::compare`). Reads only.
use flaccompagnon_core::compare::{compare_files, Comparison};
use std::path::PathBuf;

#[tauri::command]
pub async fn compare_audio(a: String, b: String) -> Result<Comparison, String> {
    tauri::async_runtime::spawn_blocking(move || {
        compare_files(&PathBuf::from(a), &PathBuf::from(b))
    })
    .await
    .map_err(|e| e.to_string())?
}
