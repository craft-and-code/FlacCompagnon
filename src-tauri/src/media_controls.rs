//! Process-owned OS media controls. Main-thread storage preserves AppKit affinity;
//! the serial audio owner publishes status, while the frontend owns queue navigation.
use serde::Serialize;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, PlatformConfig};
use std::{cell::RefCell, sync::mpsc};
#[cfg(target_os = "windows")]
use tauri::Manager;
use tauri::{AppHandle, Emitter};

thread_local! {
    static CONTROLS: RefCell<Result<MediaControls, String>> = RefCell::new(Err("Media controls have not been initialized.".into()));
}

/// Transport-only events sent to the same controller as the visible buttons.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaAction {
    /// Start or resume without pausing an already playing track.
    Play,
    /// Pause an admitted playing track.
    Pause,
    /// Follow the visible play/pause control.
    Toggle,
    /// Advance within the current queue.
    Next,
    /// Return within the current queue.
    Previous,
    /// Retire the current preview.
    Stop,
}

fn action(event: MediaControlEvent) -> Option<MediaAction> {
    match event {
        MediaControlEvent::Play => Some(MediaAction::Play),
        MediaControlEvent::Pause => Some(MediaAction::Pause),
        MediaControlEvent::Toggle => Some(MediaAction::Toggle),
        MediaControlEvent::Next => Some(MediaAction::Next),
        MediaControlEvent::Previous => Some(MediaAction::Previous),
        MediaControlEvent::Stop => Some(MediaAction::Stop),
        _ => None,
    }
}

/// Native playback state; no webview timing or desired output is used as evidence.
#[derive(Clone, Copy)]
pub enum State {
    /// No admitted output remains active.
    Stopped,
    /// An admitted output retains its position while paused.
    Paused,
    /// An admitted output is running.
    Playing,
}
impl State {
    fn playback(self) -> MediaPlayback {
        match self {
            Self::Stopped => MediaPlayback::Stopped,
            Self::Paused => MediaPlayback::Paused { progress: None },
            Self::Playing => MediaPlayback::Playing { progress: None },
        }
    }
}

/// Register only transport controls, without a global keyboard/accessibility hook.
pub fn init(app: &AppHandle) {
    let result = (|| {
        #[cfg(target_os = "windows")]
        let hwnd = Some(
            app.get_webview_window("main")
                .ok_or("Main window is unavailable.")?
                .hwnd()
                .map_err(|e| e.to_string())?
                .0 as *mut std::ffi::c_void,
        );
        #[cfg(not(target_os = "windows"))]
        let hwnd = None;
        let mut controls = MediaControls::new(PlatformConfig {
            dbus_name: "flaccompagnon",
            display_name: "FlacCompagnon",
            hwnd,
        })
        .map_err(|error| error.to_string())?;
        let events = app.clone();
        controls
            .attach(move |event| {
                if let Some(action) = action(event) {
                    let _ = events.emit("media://action", action);
                }
            })
            .map_err(|error| error.to_string())?;
        controls
            .set_playback(MediaPlayback::Stopped)
            .map_err(|error| error.to_string())?;
        Ok(controls)
    })();
    CONTROLS.with(|slot| *slot.borrow_mut() = result);
}

/// Report optional OS integration failures without preventing analysis or playback.
pub async fn status(app: AppHandle) -> Result<(), String> {
    let (tx, rx) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let result = CONTROLS.with(|slot| slot.borrow().as_ref().map(|_| ()).map_err(Clone::clone));
        let _ = tx.send(result);
    })
    .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|error| error.to_string())?)
        .await
        .map_err(|error| error.to_string())?
}

/// Queue publication from the serial audio owner; retired requests cannot reclaim OS status.
pub fn publish(app: &AppHandle, owner: u64, state: State, title: Option<String>) {
    let events = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        if !crate::playback::is_current_request(owner) {
            return;
        }
        CONTROLS.with(|slot| {
            let mut slot = slot.borrow_mut();
            let Ok(controls) = slot.as_mut() else {
                return;
            };
            let result = (|| {
                if let Some(title) = title.as_deref() {
                    controls
                        .set_metadata(MediaMetadata {
                            title: Some(title),
                            ..Default::default()
                        })
                        .map_err(|error| error.to_string())?;
                }
                controls
                    .set_playback(state.playback())
                    .map_err(|error| error.to_string())
            })();
            if let Err(error) = result {
                let _ = events.emit("media://error", format!("Media controls: {error}"));
            }
        });
    }) {
        let _ = app.emit("media://error", format!("Media controls: {error}"));
    }
}

#[cfg(test)]
#[path = "../tests/unit/media_controls.rs"]
mod tests;
