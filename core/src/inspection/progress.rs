//! How far opening a track for the inspector has got, for a live status line.
//!
//! Opening reads the file twice over: once to hash it (the report and the
//! saved views are tied to its exact bytes), then once to decode every
//! sample. On a long Hi-Res file that takes seconds, which a plain spinner
//! cannot explain.

/// One step of [`super::Source::open_with_preview`], reported as it happens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenStage {
    /// Reading the file's bytes for its SHA-256 and CRC32: `done` of
    /// `total` bytes so far (on a slow disk this alone takes a minute).
    Hashing {
        /// Bytes read so far.
        done: u64,
        /// Bytes in the whole file.
        total: u64,
    },
    /// Decoding samples: `done` of `total` frames so far.
    Decoding {
        /// Frames decoded so far.
        done: u64,
        /// Frames in the whole track.
        total: u64,
    },
    /// Every sample decoded; finishing peaks, clips and the overview.
    Measuring,
}

/// Receives [`OpenStage`]s on the decoding thread. Called often while
/// decoding; a receiver that forwards them across threads should throttle.
pub type OpenProgress<'a> = &'a (dyn Fn(OpenStage) + Sync);

/// Decoding reports at most this many steps per track, so a receiver is not
/// called once per packet (thousands of times on a long file).
pub(super) const STEPS: u64 = 400;
