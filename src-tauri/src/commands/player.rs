//! IPC performs only synchronous enqueueing so a later Stop cannot overtake
//! an async Play task before its native intent has even been captured.
use super::inspection::Inspection;
use crate::playback;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::Manager;

/// Queue one preview. Started/error events identify its native open result.
#[tauri::command]
pub fn play_track(
    inspection: tauri::State<'_, Inspection>,
    path: String,
    output: Option<playback::OutputSettings>,
    start_seconds: Option<f64>,
    inspection_id: Option<u64>,
) -> Result<u64, String> {
    let path = PathBuf::from(path);
    let source = inspection_id
        .map(|id| inspection.playback_source(id, Some(&path)))
        .transpose()?;
    playback::request_play(
        path,
        output.unwrap_or_default(),
        start_seconds.unwrap_or_default(),
        source,
    )
}
/// Retire current and pending playback; native cleanup is asynchronous.
#[tauri::command]
pub fn stop_playback() -> Result<(), String> {
    playback::stop()
}
/// Queue pause for the exact displayed request.
#[tauri::command]
pub fn pause_playback(request_id: u64) -> Result<(), String> {
    playback::request_pause(request_id)
}
/// Queue resume for the exact displayed request.
#[tauri::command]
pub fn resume_playback(
    inspection: tauri::State<'_, Inspection>,
    request_id: u64,
    inspection_id: Option<u64>,
) -> Result<(), String> {
    let source = inspection_id
        .map(|id| inspection.playback_source(id, None))
        .transpose()?;
    playback::request_resume(request_id, source)
}
/// Queue a bounded seek for the exact displayed request.
#[tauri::command]
pub fn seek_playback(
    inspection: tauri::State<'_, Inspection>,
    request_id: u64,
    seconds: f64,
    seek_revision: u32,
    inspection_id: Option<u64>,
) -> Result<(), String> {
    let source = inspection_id
        .map(|id| inspection.playback_source(id, None))
        .transpose()?;
    playback::request_seek(request_id, seconds, seek_revision, source)
}
/// Read the source envelope outside the transport thread for its current request.
#[tauri::command]
pub async fn playback_waveform(
    app: tauri::AppHandle,
    cache: tauri::State<'_, Arc<crate::waveform_cache::WaveformCache>>,
    request_id: u64,
    path: PathBuf,
    prefetch: Option<bool>,
) -> Result<flaccompagnon_core::waveform::Waveform, String> {
    if !path.is_absolute() || !flaccompagnon_core::scan::is_supported_audio(&path) {
        return Err("Expected an audio file.".into());
    }
    let dir = app
        .path()
        .app_cache_dir()
        .ok()
        .map(|dir| dir.join("playback-waveforms"));
    let cache = Arc::clone(cache.inner());
    tauri::async_runtime::spawn_blocking(move || {
        cache.load(dir.as_deref(), &path, request_id, prefetch.unwrap_or(false))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Retain the independent PCM volume; it is never applied to DoP.
#[tauri::command]
pub fn set_volume(volume: f32) {
    playback::set_volume(volume);
}
/// Queue an independent native mute.
#[tauri::command]
pub fn set_muted(muted: bool) -> Result<(), String> {
    playback::set_muted(muted)
}
/// Inventory only. Enumeration does not certify DoP support or open a DAC.
#[tauri::command]
pub async fn playback_devices() -> Result<Vec<playback::Device>, String> {
    tauri::async_runtime::spawn_blocking(playback::devices)
        .await
        .map_err(|error| error.to_string())?
}

/// Read native gain after a WebView reload without resetting its retained value.
#[tauri::command]
pub fn playback_gain() -> playback::GainSettings {
    playback::gain_state()
}
/// Availability of the optional OS media-key bridge.
#[tauri::command]
pub async fn media_controls_status(app: tauri::AppHandle) -> Result<(), String> {
    crate::media_controls::status(app).await
}

/// Inspect/edit a portable profile, or queue an owner-checked shared filter update.
#[tauri::command]
pub async fn playback_profile(
    profile: Option<String>,
    response_rate: Option<u32>,
    operation: Option<String>,
    apply_request_id: Option<u64>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let document = playback::profile_document(profile.as_deref())?;
        if let Some(owner) = apply_request_id {
            if operation.is_some() || response_rate.is_some() {
                return Err("Live application and editor operations are exclusive.".into());
            }
            let profile = aede_audio::playback::PlaybackProfile::from_json(&document)?;
            let live = playback::apply_profile(owner, profile)?;
            return Ok(serde_json::json!({
                "version": 1,
                "application": if live { "live_filters" } else { "next_open" },
            })
            .to_string());
        }
        let profile = aede_audio::playback::PlaybackProfile::from_json(&document)?;
        if let Some(reply) = aede_audio::room_capture::editor_reply_with_quiet(
            &profile,
            response_rate,
            operation.as_deref(),
            playback::stop_for_measurement,
        )? {
            return Ok(reply);
        }
        aede_autoeq::editor_reply(&profile, response_rate, operation.as_deref())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// One shared local-user preset operation; no source or filesystem path comes from IPC.
#[tauri::command]
pub async fn playback_presets(request: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        aede_audio::playback::PresetStore::shared()?.execute(&request)
    })
    .await
    .map_err(|error| error.to_string())?
}
