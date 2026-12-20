//! One background waveform decoder, with foreground reads ahead of speculation.

mod storage;

use flaccompagnon_core::{
    spectrogram::requires_dsd_decoder,
    waveform::{analyze_file, Waveform},
};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Condvar, Mutex,
    },
    time::Duration,
};
use storage::Stamp;

const RETIRED: &str = "Playback request was superseded.";

#[derive(Default)]
pub(crate) struct WaveformCache {
    state: Mutex<State>,
    released: Condvar,
}

#[derive(Default)]
struct State {
    job: Option<Arc<Job>>,
    latest: Option<(Stamp, Waveform)>,
}

struct Job {
    stamp: Stamp,
    owner: AtomicU64,
    cancelled: AtomicBool,
}

struct Slot<'a>(&'a WaveformCache);

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        if let Ok(mut state) = self.0.state.lock() {
            state.job = None;
        }
        self.0.released.notify_all();
    }
}

impl WaveformCache {
    /// Return the current source envelope or prepare it for an upcoming track.
    pub(crate) fn load(
        &self,
        dir: Option<&Path>,
        path: &Path,
        owner: u64,
        prefetch: bool,
    ) -> Result<Waveform, String> {
        self.get(
            dir,
            path,
            owner,
            prefetch,
            crate::playback::is_current_request,
            |path, cancelled| {
                let ffmpeg = requires_dsd_decoder(path)
                    .then(crate::ffmpeg::resolve_ffmpeg)
                    .flatten();
                analyze_file(path, ffmpeg.as_deref(), cancelled).map_err(|error| error.to_string())
            },
        )
    }

    fn get(
        &self,
        dir: Option<&Path>,
        path: &Path,
        owner: u64,
        prefetch: bool,
        admitted: impl Fn(u64) -> bool,
        decode: impl FnOnce(&Path, &dyn Fn() -> bool) -> Result<Waveform, String>,
    ) -> Result<Waveform, String> {
        let unavailable = |_| "Waveform worker is unavailable.".to_string();
        loop {
            if !admitted(owner) {
                return Err(RETIRED.into());
            }
            let stamp = Stamp::read(path)?;
            let mut state = self.state.lock().map_err(unavailable)?;
            if !admitted(owner) {
                return Err(RETIRED.into());
            }
            let cached = state
                .latest
                .as_ref()
                .filter(|(source, _)| stamp.cacheable() && *source == stamp)
                .map(|(_, waveform)| waveform.clone())
                .or_else(|| dir.and_then(|dir| storage::get(dir, &stamp)));
            if let Some(waveform) = cached {
                drop(state);
                if Stamp::read(path)? != stamp {
                    return Err("Audio source changed while reading its waveform.".into());
                }
                return admitted(owner)
                    .then_some(waveform)
                    .ok_or_else(|| RETIRED.into());
            }
            if let Some(job) = state.job.as_ref() {
                if prefetch {
                    return Err("Waveform worker is busy.".into());
                }
                if job.stamp == stamp {
                    // The queued track became current. Reuse its in-flight decode.
                    job.owner.store(owner, Ordering::Relaxed);
                } else {
                    job.cancelled.store(true, Ordering::Relaxed);
                }
                let (waiting, _) = self
                    .released
                    .wait_timeout(state, Duration::from_millis(100))
                    .map_err(|_| "Waveform worker is unavailable.".to_string())?;
                drop(waiting);
                continue;
            }

            let job = Arc::new(Job {
                stamp,
                owner: AtomicU64::new(owner),
                cancelled: AtomicBool::new(false),
            });
            state.job = Some(job.clone());
            drop(state);
            let _slot = Slot(self);
            let cancelled = || {
                job.cancelled.load(Ordering::Relaxed)
                    || !admitted(job.owner.load(Ordering::Relaxed))
            };
            let waveform = decode(&job.stamp.path, &cancelled)?;
            if Stamp::read(path)? != job.stamp {
                return Err("Audio source changed while reading its waveform.".into());
            }
            if let Some(dir) = dir {
                storage::put(dir, &job.stamp, &waveform);
            }
            self.state.lock().map_err(unavailable)?.latest =
                Some((job.stamp.clone(), waveform.clone()));
            return admitted(owner)
                .then_some(waveform)
                .ok_or_else(|| RETIRED.into());
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/waveform_cache.rs"]
mod tests;
