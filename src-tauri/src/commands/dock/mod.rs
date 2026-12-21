//! Task progress in the macOS Dock or the platform taskbar.

#[cfg(target_os = "macos")]
mod macos;

use tauri::WebviewWindow;

/// Update the main window's taskbar progress and badge.
#[tauri::command]
pub(crate) fn set_dock_status(
    window: WebviewWindow,
    progress: Option<u8>,
    failed: bool,
    badge: Option<u32>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Dock status belongs to the main window".into());
    }

    let progress = if failed {
        Some(100)
    } else {
        progress
            .filter(|&value| value > 0)
            .map(|value| value.min(100))
    };

    #[cfg(target_os = "macos")]
    {
        window
            .run_on_main_thread(move || macos::update(progress, failed, badge))
            .map_err(|error| error.to_string())
    }

    #[cfg(any(target_os = "linux", windows))]
    {
        use tauri::window::{ProgressBarState, ProgressBarStatus};

        let status = match (progress, failed) {
            (_, true) => ProgressBarStatus::Error,
            (Some(_), false) => ProgressBarStatus::Normal,
            (None, false) => ProgressBarStatus::None,
        };
        window
            .set_progress_bar(ProgressBarState {
                status: Some(status),
                progress: progress.map(u64::from),
            })
            .map_err(|error| error.to_string())?;
        #[cfg(target_os = "linux")]
        window
            .set_badge_count(badge.map(i64::from))
            .map_err(|error| error.to_string())?;
        #[cfg(windows)]
        let _ = badge;
        Ok(())
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
    {
        let _ = (progress, badge);
        Ok(())
    }
}
