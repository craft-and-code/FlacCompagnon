//! Thin command wrappers over the online providers in [`crate::lookup`] and
//! the update check in [`crate::updates`].
//!
//! These are the only commands that reach the network, and only ever from an
//! explicit "Search online" or "Check for Updates" request (or the update
//! check at startup, which the user has to switch on). They hold no logic — the providers do —
//! but they are what makes the surface visible in one place: if a command
//! that talks to the internet is ever added, it belongs here and nowhere else.

use crate::credentials::CredentialStore;
use crate::lookup::{LookupCandidate, LookupRelease};

async fn saved_token(store: tauri::State<'_, CredentialStore>) -> Result<String, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.token_for_request())
        .await
        .map_err(|_| "Credential worker failed. Restart the app.".to_string())?
}

/// Search MusicBrainz for releases matching free-text `query`.
#[tauri::command]
pub async fn lookup_musicbrainz(query: String) -> Result<Vec<LookupCandidate>, String> {
    crate::lookup::musicbrainz_search(query).await
}

/// Full track list (and cover art, if any) for a MusicBrainz release chosen
/// from [`lookup_musicbrainz`]'s results.
#[tauri::command]
pub async fn lookup_musicbrainz_detail(id: String) -> Result<LookupRelease, String> {
    crate::lookup::musicbrainz_detail(id).await
}

/// Search Discogs with a token read from the system credential store.
/// The secret is never supplied by or returned to the lookup frontend.
#[tauri::command]
pub async fn lookup_discogs(
    query: String,
    store: tauri::State<'_, CredentialStore>,
) -> Result<Vec<LookupCandidate>, String> {
    let token = saved_token(store).await?;
    crate::lookup::discogs_search(query, token).await
}

/// Full track list (and cover art, if any) for a Discogs release chosen from
/// [`lookup_discogs`]'s results.
#[tauri::command]
pub async fn lookup_discogs_detail(
    id: String,
    store: tauri::State<'_, CredentialStore>,
) -> Result<LookupRelease, String> {
    let token = saved_token(store).await?;
    crate::lookup::discogs_detail(id, token).await
}

/// Ask GitHub whether a newer release exists (Tools → Check for Updates).
#[tauri::command]
pub async fn check_for_updates() -> Result<crate::updates::UpdateInfo, String> {
    crate::updates::check().await
}

#[derive(serde::Serialize, Clone)]
pub struct DownloadProgress {
    received: u64,
    total: u64,
}

fn downloads(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    app.path()
        .download_dir()
        .map_err(|_| "This system has no Downloads folder.".to_string())
}

/// Download and verify the installer shown in the update window.
#[tauri::command]
pub async fn download_update(
    app: tauri::AppHandle,
    version: String,
    on_progress: tauri::ipc::Channel<DownloadProgress>,
) -> Result<String, String> {
    let folder = downloads(&app)?;
    let path = crate::updates::download(&folder, &version, |received, total| {
        let _ = on_progress.send(DownloadProgress { received, total });
    })
    .await?;
    Ok(path.display().to_string())
}

/// Open a verified installer that [`download_update`] saved.
#[tauri::command]
pub fn open_update_installer(app: tauri::AppHandle, path: String) -> Result<(), String> {
    crate::updates::open_installer(std::path::Path::new(&path), &downloads(&app)?)
}

/// Open the release page the update check returned.
#[tauri::command]
pub fn open_release_page(page: String) -> Result<(), String> {
    crate::updates::open_release_page(&page)
}
