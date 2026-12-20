//! Live detail for the analysis screen: which phase a batch is in, the files
//! being worked on and the step each is at, and the bytes behind an estimate.
//!
//! The plain `analyze://progress` count stays as it was. This adds
//! `analyze://status`, a snapshot sent on every phase change and twice a
//! second while files run, and `analyze://file`, one finished result at a
//! time so the screen can tally verdicts before the batch ends.

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use flaccompagnon_core::{FileAnalysis, Stage};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::file_name;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Phase {
    Scanning,
    Analyzing,
}

#[derive(Clone, Serialize)]
pub(crate) struct ActiveFile {
    index: usize,
    file: String,
    stage: &'static str,
    elapsed_ms: u64,
    size_bytes: u64,
}

#[derive(Clone, Serialize)]
pub(crate) struct AnalysisStatus {
    phase: Phase,
    root: String,
    /// Audio files the scan found, before reuse.
    found: usize,
    /// Unchanged files kept from the previous results.
    skipped: usize,
    scan_ms: u64,
    total: usize,
    total_bytes: u64,
    done: usize,
    done_bytes: u64,
    elapsed_ms: u64,
    threads: usize,
    active: Vec<ActiveFile>,
}

#[derive(Clone, Serialize)]
struct FileDone<'a> {
    file: &'a FileAnalysis,
    elapsed_ms: u64,
}

struct Running {
    started: Instant,
    stage: Stage,
}

struct PendingFile {
    index: usize,
    size_bytes: u64,
}

struct State {
    phase: Phase,
    found: usize,
    skipped: usize,
    scan_ms: u64,
    threads: usize,
    files: HashMap<PathBuf, PendingFile>,
    total_bytes: u64,
    done: usize,
    done_bytes: u64,
    active: HashMap<PathBuf, Running>,
}

pub(crate) struct Tracker {
    app: AppHandle,
    root: String,
    started: Instant,
    state: Mutex<State>,
}

fn millis(d: Duration) -> u64 {
    d.as_millis().try_into().unwrap_or(u64::MAX)
}

impl Tracker {
    pub(crate) fn new(app: AppHandle, root: String) -> Self {
        let tracker = Self {
            app,
            root,
            started: Instant::now(),
            state: Mutex::new(State {
                phase: Phase::Scanning,
                found: 0,
                skipped: 0,
                scan_ms: 0,
                threads: 0,
                files: HashMap::new(),
                total_bytes: 0,
                done: 0,
                done_bytes: 0,
                active: HashMap::new(),
            }),
        };
        tracker.emit();
        tracker
    }

    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// The scan is over: `pending` will be analyzed, `skipped` were reused.
    pub(crate) fn scanned(&self, pending: &[PathBuf], skipped: usize, threads: usize) {
        let files: HashMap<_, _> = pending
            .iter()
            .enumerate()
            .map(|(index, path)| {
                let size_bytes = path.metadata().map_or(0, |m| m.len());
                (path.clone(), PendingFile { index, size_bytes })
            })
            .collect();
        {
            let mut state = self.state();
            state.phase = Phase::Analyzing;
            state.found = pending.len() + skipped;
            state.skipped = skipped;
            state.scan_ms = millis(self.started.elapsed());
            state.threads = threads;
            state.total_bytes = files.values().map(|file| file.size_bytes).sum();
            state.files = files;
        }
        self.emit();
    }

    pub(crate) fn stage(&self, path: &Path, stage: Stage) {
        let mut state = self.state();
        let started = state
            .active
            .get(path)
            .map_or_else(Instant::now, |running| running.started);
        state
            .active
            .insert(path.to_path_buf(), Running { started, stage });
    }

    /// A worker is done with `path`; `result` is `None` when it was interrupted.
    pub(crate) fn finish(&self, path: &Path, result: Option<&FileAnalysis>) {
        let elapsed_ms = {
            let mut state = self.state();
            let running = state.active.remove(path);
            if result.is_some() {
                state.done += 1;
                state.done_bytes += state.files.get(path).map_or(0, |file| file.size_bytes);
            }
            running.map_or(0, |r| millis(r.started.elapsed()))
        };
        if let Some(file) = result {
            let _ = self
                .app
                .emit("analyze://file", FileDone { file, elapsed_ms });
        }
    }

    pub(crate) fn emit(&self) {
        let status = {
            let state = self.state();
            let active = state
                .active
                .iter()
                .filter_map(|(path, running)| {
                    let pending = state.files.get(path)?;
                    Some(ActiveFile {
                        index: pending.index,
                        file: file_name(path),
                        stage: running.stage.id(),
                        elapsed_ms: millis(running.started.elapsed()),
                        size_bytes: pending.size_bytes,
                    })
                })
                .collect();
            AnalysisStatus {
                phase: state.phase,
                root: self.root.clone(),
                found: state.found,
                skipped: state.skipped,
                scan_ms: state.scan_ms,
                total: state.files.len(),
                total_bytes: state.total_bytes,
                done: state.done,
                done_bytes: state.done_bytes,
                elapsed_ms: millis(self.started.elapsed()),
                threads: state.threads,
                active,
            }
        };
        let _ = self.app.emit("analyze://status", status);
    }

    /// Send a snapshot every half second while `work` runs, so elapsed times
    /// and stages move even when no file finishes for a while.
    pub(crate) fn ticking<R: Send>(&self, work: impl FnOnce() -> R + Send) -> R {
        let stop = AtomicBool::new(false);
        let result = std::thread::scope(|scope| {
            let ticker = scope.spawn(|| {
                while !stop.load(Ordering::Relaxed) {
                    std::thread::park_timeout(Duration::from_millis(500));
                    if !stop.load(Ordering::Relaxed) {
                        self.emit();
                    }
                }
            });
            let result = work();
            stop.store(true, Ordering::Relaxed);
            ticker.thread().unpark();
            result
        });
        self.emit();
        result
    }
}
