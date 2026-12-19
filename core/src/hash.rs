//! Whole-file fingerprints: MD5, CRC32 and SHA-256 over the bytes on disk.
//!
//! # What these are, and what they are not
//!
//! These hash the **file**, tags and cover art included — not the audio. Two
//! files carrying bit-identical audio but a different `ARTIST` tag get
//! different fingerprints here, and that is the point: this is the identity
//! of the file as an object, the value that `.sfv` checksums, download
//! verification and duplicate hunts all work with.
//!
//! The audio-level counterpart already exists elsewhere and answers a
//! different question: [`crate::decode::FlacMd5Status`] compares the decoded
//! samples against the MD5 a FLAC stores in its own header, which is
//! unchanged by retagging and identical across a FLAC and the WAV decoded
//! from it. Neither replaces the other, and confusing the two is easy enough
//! that the field names say `file_` out loud.
//!
//! # Why three, and why one pass
//!
//! CRC32 is what the `.sfv` files shipped with lossless releases use, and
//! what most download tools report; MD5 is what everything else uses. They
//! are wanted by different people for the same file, and computing them
//! separately would read the whole file twice for no reason — a 90 MB track
//! is not free to read, and a folder holds hundreds of them. One read feeds
//! all three, including SHA-256 for retained integrity baselines.
//!
//! CRC32 is a *checksum*, not a cryptographic hash: it detects accidental
//! corruption, and collisions can be constructed deliberately. It is here
//! because release conventions use it, not as evidence of anything.

use std::fs::OpenOptions;
use std::io::Read;
use std::path::Path;

use md5::{Digest, Md5};

/// How much is read per iteration. Large enough that the syscall overhead
/// disappears against the hashing, small enough to stay out of the way of the
/// analysis buffers running alongside it.
const CHUNK: usize = 1 << 20; // 1 MiB

/// A file's three fingerprints, as lowercase hex.
///
/// Strings rather than the raw values because every consumer — the table, the
/// CSV, the JSON report — wants the text, and formatting it once here keeps
/// the three from disagreeing about padding or case.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct FileDigest {
    /// SHA-256 of the file bytes, for retained integrity baselines.
    pub sha256: String,
    /// MD5 of the file's bytes, 32 lowercase hex characters.
    pub md5: String,
    /// CRC32 (IEEE, the `.sfv` variant) of the file's bytes, 8 lowercase hex
    /// characters, zero-padded — an unpadded CRC is the classic way two
    /// tools disagree about the same file.
    pub crc32: String,
}

/// Read `path` once and return all three fingerprints.
///
/// Errors are the caller's to interpret: an unreadable file still deserves a
/// row in the table, just without these two columns filled in.
pub fn file_digest(path: &Path) -> std::io::Result<FileDigest> {
    file_digest_cancellable(path, &|| false)
}

/// Compute all whole-file fingerprints in one cancellable read.
pub fn file_digest_cancellable(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> std::io::Result<FileDigest> {
    file_digest_reporting(path, cancelled, &|_, _| {})
}

/// [`file_digest_cancellable`], also telling `read` how many of the file's
/// bytes have been read after each chunk: `(done, total)`.
pub fn file_digest_reporting(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
    read: &dyn Fn(u64, u64),
) -> std::io::Result<FileDigest> {
    let named = std::fs::symlink_metadata(path)?;
    if !named.is_file() {
        return Err(std::io::Error::other("hashing requires a regular file"));
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let mut file = options.open(path)?;
    let before = file.metadata()?;
    if !same_source(&named, &before) {
        return Err(std::io::Error::other("hashing requires a regular file"));
    }
    let mut sha =
        aede_audio::integrity::TransportDigest::new(0, 1).map_err(std::io::Error::other)?;
    let mut md5 = Md5::new();
    let mut crc = crc32fast::Hasher::new();
    let mut buf = vec![0u8; CHUNK];
    let total = before.len();
    let mut done = 0u64;
    read(0, total);
    loop {
        if cancelled() {
            return Err(std::io::Error::other("cancelled"));
        }
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        // `get` rather than indexing: `read` promises `n <= buf.len()`, but
        // this crate does not take a promise as a reason to allow a panic on
        // a path that touches user files.
        let Some(chunk) = buf.get(..n) else { break };
        sha.push(0, chunk).map_err(std::io::Error::other)?;
        md5.update(chunk);
        crc.update(chunk);
        done = done.saturating_add(n as u64);
        read(done, total);
    }
    let after = file.metadata()?;
    let named_after = std::fs::symlink_metadata(path)?;
    if cancelled() || !same_source(&before, &after) || !same_source(&before, &named_after) {
        return Err(std::io::Error::other("source changed or check cancelled"));
    }
    Ok(FileDigest {
        sha256: sha.digest(),
        md5: format!("{:x}", md5.finalize()),
        crc32: format!("{:08x}", crc.finalize()),
    })
}

#[cfg(test)]
#[path = "../tests/unit/hash.rs"]
mod tests;

// Shared by the EAC multi-pass check and file hashing: replacement is not an unchanged source.
pub(crate) fn same_source(a: &std::fs::Metadata, b: &std::fs::Metadata) -> bool {
    if !same_file_and_mtime(a, b) {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        a.ctime() == b.ctime() && a.ctime_nsec() == b.ctime_nsec()
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// A weaker comparison for deciding whether to start a fresh read of the same file.
/// Unix change time still has to match before accepting any completed analysis.
pub(crate) fn same_file_and_mtime(a: &std::fs::Metadata, b: &std::fs::Metadata) -> bool {
    let base =
        a.is_file() && b.is_file() && a.len() == b.len() && a.modified().ok() == b.modified().ok();
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        base && a.dev() == b.dev() && a.ino() == b.ino()
    }
    #[cfg(not(unix))]
    {
        base && a.created().ok() == b.created().ok()
    }
}
