//! Keep one active decoder plus recent overviews that can be reopened without PCM.

use flaccompagnon_core::inspection::{Overview, Source};
use std::{
    collections::VecDeque,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
};

const RECENT_OVERVIEWS: usize = 32;
type Opened = (Arc<Source>, Overview);

#[derive(Clone)]
pub(super) struct Session {
    id: u64,
    pub(super) path: PathBuf,
    cancelled: Arc<AtomicBool>,
    source: Option<Arc<Source>>,
}

impl Session {
    pub(super) fn stale(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }

    pub(super) fn source(&self) -> Result<&Source, String> {
        self.source
            .as_deref()
            .ok_or_else(|| "Track not ready".into())
    }

    pub(super) fn reuse(&self, cached: Option<Opened>) -> Option<Opened> {
        cached.filter(|(source, _)| source.verify_current(&|| self.stale()).is_ok())
    }
}

#[derive(Default)]
struct Sessions {
    active: Option<Session>,
    recent: VecDeque<(PathBuf, Opened)>,
}

/// Desktop inspection state belongs to this application instance.
#[derive(Default)]
pub struct Inspection(Mutex<Sessions>);

impl Inspection {
    fn lock(&self) -> Result<MutexGuard<'_, Sessions>, String> {
        self.0.lock().map_err(|_| "Inspector unavailable".into())
    }

    pub(super) fn session(&self, id: u64) -> Result<Session, String> {
        self.lock()?
            .active
            .as_ref()
            .filter(|s| s.id == id)
            .cloned()
            .ok_or_else(|| "Inspection closed".into())
    }

    pub(super) fn begin(
        &self,
        id: u64,
        path: PathBuf,
        reuse: bool,
    ) -> Result<(Session, Option<Opened>), String> {
        let session = Session {
            id,
            path,
            cancelled: Arc::default(),
            source: None,
        };
        let mut state = self.lock()?;
        if let Some(old) = state.active.replace(session.clone()) {
            old.cancelled.store(true, Ordering::Relaxed);
        }
        let cached = if reuse {
            state
                .recent
                .iter()
                .find(|(path, _)| path == &session.path)
                .map(|(_, opened)| opened.clone())
        } else {
            None
        };
        Ok((session, cached))
    }

    pub(super) fn publish(&self, id: u64, (source, overview): Opened) -> Result<Overview, String> {
        let mut state = self.lock()?;
        let session = state
            .active
            .as_mut()
            .filter(|s| s.id == id)
            .ok_or("Inspection closed")?;
        session.source = Some(source.clone());
        let path = session.path.clone();
        let recent = &mut state.recent;
        recent.retain(|(old_path, _)| old_path != &path);
        recent.push_front((path, (Arc::new(source.without_samples()), overview.clone())));
        recent.truncate(RECENT_OVERVIEWS);
        Ok(overview)
    }

    pub(super) fn close(&self, id: u64) -> Result<(), String> {
        if let Some(old) = self.lock()?.active.take_if(|s| s.id == id) {
            old.cancelled.store(true, Ordering::Relaxed);
        }
        Ok(())
    }
}
