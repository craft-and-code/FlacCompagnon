//! Keep graph data tied to the exact bytes that supplied the inspection overview.

use super::invalid;
use crate::hash::{file_digest_cancellable, same_file_and_mtime, same_source};
use crate::AnalysisError;
use std::{fs::Metadata, path::Path, sync::Mutex};

pub(super) struct Revision {
    stamp: Mutex<Metadata>,
    sha256: String,
}

impl Revision {
    pub(super) fn new(stamp: Metadata, sha256: String) -> Self {
        Self {
            stamp: Mutex::new(stamp),
            sha256,
        }
    }

    #[cfg(not(unix))]
    pub(super) fn verify_digest(
        &self,
        path: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), AnalysisError> {
        if file_digest_cancellable(path, cancelled)?.sha256 == self.sha256 {
            Ok(())
        } else {
            Err(invalid())
        }
    }

    pub(super) fn admit(
        &self,
        path: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Metadata, AnalysisError> {
        let current = path.symlink_metadata()?;
        let previous = self.stamp.lock().map_err(|_| invalid())?.clone();
        if !same_source(&previous, &current) {
            // Metadata updates can advance Unix change time alone. Recheck
            // the original digest once before reusing cached PCM or markers.
            if !same_file_and_mtime(&previous, &current)
                || file_digest_cancellable(path, cancelled)?.sha256 != self.sha256
            {
                return Err(invalid());
            }
            unchanged(path, &current, cancelled)?;
            let mut stamp = self.stamp.lock().map_err(|_| invalid())?;
            if same_source(&previous, &stamp) {
                *stamp = current.clone();
            }
        }
        Ok(current)
    }
}

pub(super) fn unchanged(
    path: &Path,
    expected: &Metadata,
    cancelled: &dyn Fn() -> bool,
) -> Result<(), AnalysisError> {
    if cancelled() || !same_source(expected, &path.symlink_metadata()?) {
        return Err(invalid());
    }
    Ok(())
}
