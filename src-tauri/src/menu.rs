//! The native menu bar.
//!
//! Clicking an item doesn't do the work itself: it emits a `menu://action`
//! event carrying the item's id, which the frontend (already the sole owner of
//! the report, the display order, cached tags, …) routes to the exact same
//! function its equivalent toolbar button calls. So there is one
//! implementation of each action, not one per trigger — and this module holds
//! no application logic at all.
//!
//! Same items on every desktop platform; on Windows/Linux this renders as an
//! in-window menu bar rather than a screen-top one. A few standard OS items
//! (Cut/Copy/Paste/Select All, so text fields behave as expected) are included
//! alongside the app-specific ones; some are no-ops on Linux where the
//! underlying toolkit doesn't support them, which is harmless.

mod spectrogram;

use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder, HELP_SUBMENU_ID};
use tauri::Emitter;

#[cfg(target_os = "macos")]
use tauri::menu::AboutMetadata;

/// The ids this app defines and forwards to the frontend. Anything else in
/// the menu (Cut/Copy/Quit/Hide/…) is handled natively by the OS and must
/// never be forwarded — hence an explicit list rather than "everything".
const APP_ACTIONS: &[&str] = &[
    "export_m3u",
    "export_m3u_extended",
    "export_csv",
    "export_json",
    "export_pdf",
    "open_report",
    "open_audio_folder",
    "analyze_folders",
    "measure_album_loudness",
    "reset",
    "add_flac_md5",
    "check_for_updates",
    "compare",
    "preferences",
    "help_overview",
    "help_results",
    "help_columns",
    "help_inspector",
    "help_shortcuts",
];

/// Build and install the menu bar, and wire its events.
pub fn build(app: &tauri::App) -> tauri::Result<()> {
    let handle = app.handle();

    let export_menu = SubmenuBuilder::new(handle, "Export")
        .text("export_m3u", "M3U")
        .text("export_m3u_extended", "M3U Extended")
        .separator()
        .text("export_csv", "CSV")
        .text("export_json", "JSON")
        .text("export_pdf", "Generate PDF…")
        .build()?;

    let analysis_menu = SubmenuBuilder::new(handle, "Analysis")
        .text("measure_album_loudness", "Measure Album Loudness")
        .build()?;
    let spectrograms_menu = spectrogram::build(app)?;

    // Actions that change files or reach the network, kept apart from the
    // read-only analysis so neither is ever one stray click away.
    let preferences = MenuItemBuilder::with_id("preferences", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(handle)?;
    let tools_menu = SubmenuBuilder::new(handle, "Tools")
        .item(&preferences)
        .separator()
        .text("compare", "Compare Two Selected Files…")
        .separator()
        .text("add_flac_md5", "Add Missing MD5 Signatures…")
        .separator()
        .text("check_for_updates", "Check for Updates…")
        .build()?;

    // Quit lives in the macOS app menu below on that platform (the standard
    // place for it); everywhere else, without that menu, File is where it
    // has to be for the app to be quittable from the menu bar at all. The
    // `mut` is only exercised on non-macOS targets — `allow` avoids a
    // platform-dependent "does not need to be mutable" warning on macOS.
    let file_menu = SubmenuBuilder::new(handle, "File").text("open_report", "Open Report…");
    #[cfg(not(target_os = "macos"))]
    let file_menu = file_menu
        .text("analyze_folders", "Analyze Folders…")
        .text("open_audio_folder", "Open Folder Without Analysis…");
    #[allow(unused_mut)]
    let mut file_menu = file_menu
        .separator()
        .item(&export_menu)
        .separator()
        .text("reset", "Reset")
        .separator()
        .close_window();
    #[cfg(not(target_os = "macos"))]
    {
        file_menu = file_menu.quit();
    }
    let file_menu = file_menu.build()?;

    let edit_menu = SubmenuBuilder::new(handle, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    // The id makes macOS treat it as the app's Help menu, with the system's
    // menu search field at its top.
    let help_menu = SubmenuBuilder::with_id(handle, HELP_SUBMENU_ID, "Help")
        .text("help_overview", "FlacCompagnon Help")
        .separator()
        .text("help_results", "Reviewing results")
        .text("help_columns", "Columns and Measurements")
        .text("help_inspector", "Inspector and Spectrograms")
        .text("help_shortcuts", "Keyboard Shortcuts")
        .build()?;

    // Same as above, mirrored: this `mut` is only exercised on macOS.
    #[allow(unused_mut)]
    let mut menu = MenuBuilder::new(handle);

    // The macOS-only application menu (the one with the app's name, first in
    // the bar). Without an explicit submenu here, macOS has nowhere to put
    // Hide/Hide Others/Show All — Cmd+H silently does nothing, because that
    // shortcut has no menu item to be bound to, not because Tauri or macOS
    // block it. `MenuBuilder`/`SubmenuBuilder` don't inject this menu
    // automatically; a fully custom menu has to add it itself.
    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(handle, "FlacCompagnon")
            .about(Some(AboutMetadata::default()))
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .quit()
            .build()?;
        menu = menu.item(&app_menu);
    }

    let menu = menu
        .item(&file_menu)
        .item(&analysis_menu)
        .item(&spectrograms_menu)
        .item(&tools_menu)
        .item(&edit_menu)
        .item(&help_menu)
        .build()?;
    app.set_menu(menu)?;

    let app_handle = app.handle().clone();
    app.on_menu_event(move |_app, event| {
        let id = event.id().as_ref();
        if APP_ACTIONS.contains(&id) || spectrogram::is_action(id) {
            let _ = app_handle.emit("menu://action", id);
        }
    });

    Ok(())
}
