//! Keep the inspected file revision tied to the native playback request.

use super::{PlaybackIntent, Source, VerifiedSource, REQUEST_SEQ};
use flaccompagnon_core::inspection::SOURCE_CHANGED;
use std::path::PathBuf;

pub(super) fn admit_inspection_source(
    intent: &PlaybackIntent,
    id: u64,
    source: Option<&Source>,
) -> Result<Option<VerifiedSource>, String> {
    intent.admit(id)?;
    let verified = source.map(|source| source.verified_source(&|| !intent.is_current(id)));
    intent.admit(id)?;
    verified.transpose().map_err(|_| SOURCE_CHANGED.into())
}

fn check_revision(
    intent: &PlaybackIntent,
    id: u64,
    source: Option<&VerifiedSource>,
) -> Result<(), String> {
    intent.admit(id)?;
    if let Some(source) = source {
        let result = source.check();
        intent.admit(id)?;
        result.map_err(|_| SOURCE_CHANGED.to_owned())?;
    }
    Ok(())
}

pub(super) fn check_playback_source(
    id: u64,
    source: Option<&VerifiedSource>,
) -> Result<(), String> {
    check_revision(&REQUEST_SEQ, id, source)
}

#[derive(Default)]
pub(super) struct PlaybackRevision(Option<ActiveSource>);

struct ActiveSource {
    owner: u64,
    path: PathBuf,
    inspection: Option<Source>,
}

impl PlaybackRevision {
    pub(super) fn bind(&mut self, owner: u64, path: PathBuf, inspection: Option<Source>) {
        self.0 = Some(ActiveSource {
            owner,
            path,
            inspection,
        });
    }

    pub(super) fn retain(&mut self, id: u64, requested: Option<Source>) {
        if let Some(active) = self.0.as_mut().filter(|active| active.owner == id) {
            if active.inspection.is_none() {
                active.inspection = requested;
            }
        }
    }

    pub(super) fn admit_control(
        &self,
        intent: &PlaybackIntent,
        id: u64,
        requested: Option<&Source>,
    ) -> Result<Option<VerifiedSource>, String> {
        let active = self
            .0
            .as_ref()
            .filter(|active| active.owner == id)
            .ok_or("Nothing is playing.")?;
        if requested.is_some_and(|source| !source.matches_path(&active.path)) {
            return Err("The inspected track does not match the playback request.".into());
        }
        // A new inspection cannot silently replace the revision of an existing transport.
        let inspection = active.inspection.as_ref();
        let bound = admit_inspection_source(intent, id, inspection)?;
        let requested = requested.filter(|source| {
            !inspection.is_some_and(|inspection| source.same_revision(inspection))
        });
        let requested = admit_inspection_source(intent, id, requested)?;
        Ok(bound.or(requested))
    }
}
