//! Lightweight source for revisiting an already verified track.

use super::{revision::unchanged, Source};
use crate::AnalysisError;
use std::{
    fs::Metadata,
    path::{Path, PathBuf},
    sync::Arc,
};

/// A checked source revision for an operation that opens a decoder after preparation.
#[derive(Clone)]
pub struct VerifiedSource {
    path: PathBuf,
    stamp: Metadata,
}

impl VerifiedSource {
    /// Check that the verified revision is still present before using the decoder.
    pub fn check(&self) -> Result<(), AnalysisError> {
        unchanged(&self.path, &self.stamp, &|| false)
    }
}

impl Source {
    /// Check that a request refers to the same path as this inspection.
    pub fn matches_path(&self, path: &Path) -> bool {
        self.path.as_path() == path
    }

    /// Tell whether two handles share the verification state of one inspection.
    pub fn same_revision(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.revision, &other.revision)
    }

    /// Keep the file identity and signal dimensions without retaining decoded audio.
    pub fn without_samples(&self) -> Self {
        Self {
            path: self.path.clone(),
            decoder: self.decoder.clone(),
            revision: self.revision.clone(),
            info: self.info,
            pcm: None,
        }
    }

    /// Check that a previously decoded source can still supply an inspection.
    pub fn verify_current(&self, cancelled: &dyn Fn() -> bool) -> Result<(), AnalysisError> {
        self.verified_stamp(cancelled).map(drop)
    }

    /// Verify the file once and keep its revision for inexpensive checks during opening.
    pub fn verified_source(
        &self,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<VerifiedSource, AnalysisError> {
        let stamp = self.verified_stamp(cancelled)?;
        Ok(VerifiedSource {
            path: self.path.clone(),
            stamp,
        })
    }

    pub(super) fn verified_stamp(
        &self,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Metadata, AnalysisError> {
        let stamp = self.revision.admit(&self.path, cancelled)?;
        // Unix change time detects writes that preserve the modification date.
        // On systems without this check, reverify the digest before reuse.
        #[cfg(not(unix))]
        self.revision.verify_digest(&self.path, cancelled)?;
        unchanged(&self.path, &stamp, cancelled)?;
        Ok(stamp)
    }
}
