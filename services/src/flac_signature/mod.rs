//! Re-encode native FLAC files whose encoder left the STREAMINFO MD5 empty.
//! The replacement is staged beside the source and verified before publication.

mod metadata;

use std::fs::{self, File, Metadata};
use std::io::{self, Seek, SeekFrom, Write};
use std::path::Path;

use aede_audio::integer::{reencode_flac_frames, FlacReencodeError};
use flaccompagnon_core::decode::compute_flac_md5;

/// What happened to one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignOutcome {
    /// The file was re-encoded with a verified MD5 and replaced.
    Signed,
    /// The file already had a signature and was left untouched.
    AlreadySigned,
}

/// Why a file was not signed.
#[derive(Debug, thiserror::Error)]
pub enum SignError {
    /// The file is not a native FLAC stream.
    #[error("not a native FLAC file")]
    NotFlac,
    /// The source audio or metadata could not be read completely.
    #[error("the source could not be read completely: {0}")]
    Damaged(String),
    /// The original changed during re-encoding.
    #[error("the file changed while it was being read; try again")]
    Changed,
    /// The codec could not re-encode the input.
    #[error("FLAC encoding failed: {0}")]
    Encode(&'static str),
    /// The staged output did not verify and was discarded.
    #[error("the re-encoded file did not verify; the original was kept")]
    NotVerified,
    /// The user cancelled before replacement.
    #[error("cancelled")]
    Cancelled,
    /// Reading, staging or replacing the file failed.
    #[error("{0}")]
    Io(#[from] io::Error),
}

impl From<FlacReencodeError> for SignError {
    fn from(error: FlacReencodeError) -> Self {
        match error {
            FlacReencodeError::Decode(error) => Self::Damaged(error.to_string()),
            FlacReencodeError::Encode(reason) => Self::Encode(reason),
            FlacReencodeError::Io(error) => Self::Io(error),
            FlacReencodeError::Cancelled => Self::Cancelled,
        }
    }
}

/// Replace an unsigned native FLAC with a verified bit-exact re-encode.
pub fn add_missing_md5(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<SignOutcome, SignError> {
    let before = fs::symlink_metadata(path)?;
    if !before.is_file() {
        return Err(SignError::NotFlac);
    }
    let mut source = File::open(path)?;
    if !same_source(&before, &source.metadata()?) {
        return Err(SignError::Changed);
    }
    let header = metadata::read_streaminfo(&mut source)?;
    if header[26..] != [0; 16] {
        return Ok(SignOutcome::AlreadySigned);
    }
    check_cancelled(cancelled)?;
    if before.permissions().readonly() {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied).into());
    }

    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let mut staged = tempfile::Builder::new()
        .prefix(".flaccompagnon-")
        .suffix(".flac")
        .tempfile_in(parent)?;
    let output = staged.as_file_mut();
    metadata::copy_metadata(&mut source, output, header, cancelled)?;
    let streaminfo = reencode_flac_frames(source.try_clone()?, output, cancelled)?;
    output.seek(SeekFrom::Start(8))?;
    output.write_all(&streaminfo)?;
    staged.as_file().set_permissions(before.permissions())?;
    #[cfg(target_os = "macos")]
    copy_macos_attributes(&source, staged.as_file())?;

    // The encoder compared its built-in MD5 to the complete source digest.
    // Read the staged file back through the validator before replacing anything.
    let verified = compute_flac_md5(staged.path(), cancelled);
    check_cancelled(cancelled)?;
    if !verified.is_ok_and(|digest| digest != [0; 16] && digest[..] == streaminfo[18..]) {
        return Err(SignError::NotVerified);
    }
    staged.as_file().sync_all()?;
    check_cancelled(cancelled)?;
    if !same_source(&before, &source.metadata()?)
        || !same_source(&before, &fs::symlink_metadata(path)?)
    {
        return Err(SignError::Changed);
    }
    staged.persist(path).map_err(|error| error.error)?;
    Ok(SignOutcome::Signed)
}

#[cfg(target_os = "macos")]
fn copy_macos_attributes(source: &File, staged: &File) -> io::Result<()> {
    use std::os::fd::AsRawFd;

    // SAFETY: the descriptors remain open for the synchronous copy. The flags
    // retain Finder metadata and ACLs without copying audio or source timestamps.
    let result = unsafe {
        libc::fcopyfile(
            source.as_raw_fd(),
            staged.as_raw_fd(),
            std::ptr::null_mut(),
            libc::COPYFILE_XATTR | libc::COPYFILE_ACL,
        )
    };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

fn check_cancelled(cancelled: &dyn Fn() -> bool) -> Result<(), SignError> {
    if cancelled() {
        return Err(SignError::Cancelled);
    }
    Ok(())
}

fn same_source(before: &Metadata, current: &Metadata) -> bool {
    let same = current.is_file()
        && before.len() == current.len()
        && before
            .modified()
            .is_ok_and(|modified| current.modified().is_ok_and(|date| date == modified));
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        same && before.dev() == current.dev()
            && before.ino() == current.ino()
            && before.ctime() == current.ctime()
            && before.ctime_nsec() == current.ctime_nsec()
    }
    #[cfg(not(unix))]
    {
        same && before.created().ok() == current.created().ok()
    }
}

#[cfg(test)]
#[path = "../../tests/unit/flac_signature.rs"]
mod tests;
