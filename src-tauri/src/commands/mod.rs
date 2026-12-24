//! Every Tauri command the frontend can invoke, one file per domain.
//!
//! Commands are deliberately thin (see AGENTS.md): validate the arguments,
//! call a domain service, map errors to a `String` the frontend can show.
//! Analysis belongs in `core`, editing in `services`, and app-specific
//! integrations in separate backend modules, all testable without a GUI.
//!
//! * [`analysis`] — run the detector over a set of targets.
//!   Its live phase, file and stage detail is in `analysis_status`.
//! * [`album_loudness`] — measure complete groups of listed tracks on demand.
//! * [`batch`] — the cancellation flag and progress plumbing those long jobs
//!   share, plus target expansion.
//! * [`convert`] — re-encode the conversion panel's imported tracks to
//!   another format, optionally copying everything else in their folders
//!   alongside. The other command here (besides [`tags`]) that writes files.
//! * [`spectrograms`] — render a lossless PNG per track through the shared Rust crate.
//! * [`report`] — write CSV/JSON reports and M3U playlists, and read a report
//!   back in.
//! * [`pdf_report`] — write one printable PDF with a page per selected track.
//! * [`tags`] — read/write tags and cover art. The only commands here that
//!   modify the user's audio files, and only on an explicit Save.
//! * [`signature`] — add the FLAC MD5 signature an encoder left out; writes
//!   16 bytes of STREAMINFO and nothing else, after decoding the whole file.
//! * [`files`] — reveal a file or open a folder in the OS file browser.
//! * [`rename`] — rename a file on disk, keeping its extension. The only
//!   command that changes where a file lives rather than what's in it.
//! * [`lookup`] — thin wrappers over the online providers in [`crate::lookup`].
//! * [`credentials`] — status, migration and explicit changes in the OS vault.
//! * [`compare`] — A/B bit-identity test of two listed files; reads only.
//! * [`player`] — start/stop/pause/seek the preview player, and its volume.

pub mod album_loudness;
pub mod analysis;
mod analysis_status;
pub mod audio_picker;
pub mod batch;
pub mod compare;
pub mod convert;
pub mod credentials;
pub mod dock;
pub mod files;
pub mod inspection;
pub mod lookup;
pub mod pdf_report;
pub mod player;
pub mod rename;
pub mod report;
pub mod signature;
pub mod spectrograms;
pub mod tags;

use std::path::Path;

/// A path's final component, or an empty string for a path that has none.
/// Used in progress events and per-file error messages, where the full path
/// would be unreadable.
pub(crate) fn file_name(p: &Path) -> String {
    p.file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string()
}
