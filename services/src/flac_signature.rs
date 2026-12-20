//! Add the MD5 signature a FLAC encoder left out.
//!
//! A FLAC file's STREAMINFO block holds an MD5 of the decoded audio; some
//! encoders write sixteen zero bytes instead, which leaves the file with
//! nothing to verify it against later. This fills those bytes in, and only
//! those: the audio, the tags and every other byte of the file stay as they
//! are, so the file keeps its size and nothing is re-encoded.
//!
//! The order is what makes it safe to run on a library:
//! 1. read STREAMINFO and refuse anything but a native FLAC file whose
//!    signature is all zeros (a file that has one keeps it, even a wrong one:
//!    a mismatch is evidence, and overwriting it would erase that);
//! 2. decode the whole file through the validating decoder and hash it —
//!    a damaged file is refused, never signed;
//! 3. check the file did not change meanwhile (size and modification time),
//!    then write the 16 bytes in place;
//! 4. decode it again and verify against the new signature; if that fails,
//!    put the zeros back and report the failure.

use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::SystemTime;

use flaccompagnon_core::decode::{compute_flac_md5, verify_flac_md5, FlacMd5Status};

/// Byte offset of the MD5 inside a native FLAC file: the 4-byte `fLaC`
/// marker, the 4-byte metadata block header, then STREAMINFO's 18 bytes of
/// block sizes, frame sizes and the packed rate/channels/bits/total field
/// (FLAC format specification, RFC 9639 §8.2).
const MD5_OFFSET: u64 = 26;
/// STREAMINFO is always 34 bytes long and always the first metadata block.
const STREAMINFO_LEN: u32 = 34;

/// What happened to one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignOutcome {
    /// The signature was written and the file verified against it.
    Signed,
    /// The file already had a signature; it was left untouched.
    AlreadySigned,
}

/// Why a file was not signed.
#[derive(Debug, thiserror::Error)]
pub enum SignError {
    /// Not a native FLAC file (an Ogg FLAC, a file with an ID3 prefix, or
    /// another format).
    #[error("not a native FLAC file")]
    NotFlac,
    /// The audio could not be decoded completely, so it was not signed.
    #[error("the audio could not be read completely: {0}")]
    Damaged(String),
    /// Another program changed the file while it was being hashed.
    #[error("the file changed while it was being read; try again")]
    Changed,
    /// The written signature did not verify; the zeros were put back.
    #[error("the new signature did not verify, so it was removed again")]
    NotVerified,
    /// The user cancelled.
    #[error("cancelled")]
    Cancelled,
    /// Reading or writing the file failed.
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

/// Add an MD5 signature to `path` if it has none. See the module docs.
pub fn add_missing_md5(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<SignOutcome, SignError> {
    let stored = read_stored_md5(path)?;
    if stored != [0; 16] {
        return Ok(SignOutcome::AlreadySigned);
    }
    let before = stamp(path)?;
    let digest = compute_flac_md5(path, cancelled).map_err(|error| {
        if cancelled() {
            SignError::Cancelled
        } else {
            SignError::Damaged(error.to_string())
        }
    })?;
    if stamp(path)? != before {
        return Err(SignError::Changed);
    }
    write_md5(path, &digest)?;
    match verify_flac_md5(path, true) {
        Ok(FlacMd5Status::Match) => Ok(SignOutcome::Signed),
        _ => {
            write_md5(path, &[0; 16])?;
            Err(SignError::NotVerified)
        }
    }
}

/// The MD5 currently stored in STREAMINFO, after checking that the file
/// starts with the native FLAC marker and a STREAMINFO block of the
/// specified length.
pub fn read_stored_md5(path: &Path) -> Result<[u8; 16], SignError> {
    let mut head = [0u8; 42];
    let mut file = File::open(path)?;
    if file.read_exact(&mut head).is_err() || &head[..4] != b"fLaC" {
        return Err(SignError::NotFlac);
    }
    let block_type = head[4] & 0x7f;
    let length = u32::from_be_bytes([0, head[5], head[6], head[7]]);
    if block_type != 0 || length != STREAMINFO_LEN {
        return Err(SignError::NotFlac);
    }
    let mut md5 = [0u8; 16];
    md5.copy_from_slice(&head[MD5_OFFSET as usize..]);
    Ok(md5)
}

fn write_md5(path: &Path, md5: &[u8; 16]) -> std::io::Result<()> {
    let mut file = OpenOptions::new().write(true).open(path)?;
    file.seek(SeekFrom::Start(MD5_OFFSET))?;
    file.write_all(md5)?;
    file.sync_all()
}

fn stamp(path: &Path) -> std::io::Result<(u64, Option<SystemTime>)> {
    let meta = std::fs::metadata(path)?;
    Ok((meta.len(), meta.modified().ok()))
}

#[cfg(test)]
#[path = "../tests/unit/flac_signature.rs"]
mod tests;
