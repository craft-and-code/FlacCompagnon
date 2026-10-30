//! IPC performs only synchronous enqueueing so a later Stop cannot overtake
//! an async Play task before its native intent has even been captured.
use crate::playback;
use std::path::PathBuf;

/// Queue one preview. Started/error events identify its native open result.
#[tauri::command]
pub fn play_track(path: String, output: Option<playback::OutputSettings>) -> Result<u64, String> {
    playback::request_play(PathBuf::from(path), output.unwrap_or_default())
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
pub fn resume_playback(request_id: u64) -> Result<(), String> {
    playback::request_resume(request_id)
}
/// Queue a bounded seek for the exact displayed request.
#[tauri::command]
pub fn seek_playback(request_id: u64, seconds: f64) -> Result<(), String> {
    playback::request_seek(request_id, seconds)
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

/// Validate a portable DSP profile or obtain the shared neutral template, without opening audio.
#[tauri::command]
pub async fn playback_profile(
    profile: Option<String>,
    response_rate: Option<u32>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let document = playback::profile_document(profile.as_deref())?;
        match response_rate {
            Some(rate) => Ok(aede_audio::playback::PlaybackProfile::from_json(&document)?
                .equalizer_view(rate)?
                .to_string()),
            None => Ok(document),
        }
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
