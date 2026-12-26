//! Shared native selection for analysis and tag editing.

use tauri::{async_runtime, WebviewWindow};

type Selection = Result<Vec<String>, String>;

/// Pick audio targets, leaving supported-format checks to the file listing.
#[tauri::command]
pub async fn pick_audio_targets(window: WebviewWindow, analyze: bool) -> Selection {
    let (send, mut receive) = async_runtime::channel(1);
    choose(window, analyze, send)?;
    receive
        .recv()
        .await
        .ok_or_else(|| "The audio picker closed without returning a selection.".to_string())?
}

#[cfg(target_os = "macos")]
fn choose(
    window: WebviewWindow,
    analyze: bool,
    send: async_runtime::Sender<Selection>,
) -> Result<(), String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSModalResponseCancel, NSModalResponseOK, NSOpenPanel, NSWindow};
    use objc2_foundation::NSString;

    let dispatcher = window.clone();
    dispatcher
        .run_on_main_thread(move || {
            let Some(main_thread) = MainThreadMarker::new() else {
                let _ = send.try_send(Err("The audio picker needs the main thread.".into()));
                return;
            };
            let Ok(handle) = window.ns_window() else {
                let _ = send.try_send(Err("The main window is unavailable.".into()));
                return;
            };
            // Tauri owns this NSWindow for the lifetime of the sheet. AppKit
            // retains the sheet and completion block until the user dismisses it.
            let Some(parent) = (unsafe { handle.cast::<NSWindow>().as_ref() }) else {
                let _ = send.try_send(Err("The main window is unavailable.".into()));
                return;
            };
            let panel = NSOpenPanel::openPanel(main_thread);
            let message = if analyze {
                "Choose audio files or folders to analyze"
            } else {
                "Open audio files or folders without analysis"
            };
            panel.setMessage(Some(&NSString::from_str(message)));
            panel.setCanChooseFiles(true);
            panel.setCanChooseDirectories(true);
            panel.setAllowsMultipleSelection(true);
            panel.setCanCreateDirectories(false);

            let selected = panel.clone();
            let completed = RcBlock::new(move |response| {
                let paths = if response == NSModalResponseOK {
                    selected
                        .URLs()
                        .iter()
                        .map(|url| {
                            url.path().map(|path| path.to_string()).ok_or_else(|| {
                                "One selected item has no local file path.".to_string()
                            })
                        })
                        .collect()
                } else if response == NSModalResponseCancel {
                    Ok(Vec::new())
                } else {
                    Err("The native audio picker could not be opened.".into())
                };
                let _ = send.try_send(paths);
            });
            panel.beginSheetModalForWindow_completionHandler(parent, &completed);
        })
        .map_err(|error| error.to_string())
}

#[cfg(not(target_os = "macos"))]
fn choose(
    window: WebviewWindow,
    analyze: bool,
    send: async_runtime::Sender<Selection>,
) -> Result<(), String> {
    use tauri_plugin_dialog::DialogExt;

    // These platforms expose file and folder selection as separate dialogs.
    // The File menu offers the folder picker for each workflow.
    let title = if analyze {
        "Choose audio files to analyze"
    } else {
        "Open audio files without analysis"
    };
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .pick_files(move |paths| {
            let result = paths
                .unwrap_or_default()
                .into_iter()
                .map(|path| {
                    path.into_path()
                        .map(|path| path.to_string_lossy().into_owned())
                        .map_err(|error| error.to_string())
                })
                .collect();
            let _ = send.try_send(result);
        });
    Ok(())
}
