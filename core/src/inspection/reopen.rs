//! Lightweight source for revisiting an already verified track.

use super::{invalid, Source};
use crate::hash::same_source;
use crate::AnalysisError;

impl Source {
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
        let stamp = self.revision.admit(&self.path, cancelled)?;
        // Unix change time detects writes that preserve the modification date.
        // On systems without this check, reverify the digest before reuse.
        #[cfg(not(unix))]
        self.revision.verify_digest(&self.path, cancelled)?;
        if cancelled() || !same_source(&stamp, &self.path.symlink_metadata()?) {
            return Err(invalid());
        }
        Ok(())
    }
}
