//! Machinery shared by the long-running batch commands (analysis and
//! spectrogram rendering): the cancellation flag, the progress event payload,
//! and turning what the user dropped into an actual list of audio files.
//!
//! It lives apart from both because it belongs to neither: putting it in
//! `analysis` would make `spectrograms` import from a sibling for no reason
//! other than history.

use std::sync::atomic::{AtomicU8, Ordering};

use flaccompagnon_core::parallel::AnalysisPool;
use serde::Serialize;

pub(crate) use flaccompagnon_core::{display_root, gather_targets};

const IDLE: u8 = 0;
const RUNNING: u8 = 1;
const CANCELLED: u8 = 2;

struct BatchState {
    status: AtomicU8,
}

impl BatchState {
    fn start(&self) -> Result<ActiveBatch<'_>, String> {
        self.status
            .compare_exchange(IDLE, RUNNING, Ordering::SeqCst, Ordering::SeqCst)
            .map(|_| ActiveBatch(self))
            .map_err(|_| {
                "Another analysis, conversion or spectrogram batch is already running.".into()
            })
    }

    fn cancel(&self) {
        let _ =
            self.status
                .compare_exchange(RUNNING, CANCELLED, Ordering::SeqCst, Ordering::SeqCst);
    }
}

static BATCH: BatchState = BatchState {
    status: AtomicU8::new(IDLE),
};

/// Keep the cancellation slot owned until the worker has finished its writes and cleanup.
pub(crate) struct ActiveBatch<'a>(&'a BatchState);

impl ActiveBatch<'_> {
    pub(crate) fn cancelled(&self) -> bool {
        self.0.status.load(Ordering::SeqCst) == CANCELLED
    }
}

impl Drop for ActiveBatch<'_> {
    fn drop(&mut self) {
        self.0.status.store(IDLE, Ordering::SeqCst);
    }
}

pub(crate) fn start_batch() -> Result<ActiveBatch<'static>, String> {
    BATCH.start()
}

/// Progress event payload emitted during long-running operations.
#[derive(Clone, Serialize)]
pub(crate) struct Progress {
    pub current: usize,
    pub total: usize,
    pub file: String,
}

/// Request cancellation of the batch that currently owns the worker slot.
#[tauri::command]
pub fn cancel_task() {
    BATCH.cancel();
}

/// Run a batch whose caller rolls back completed work on cancellation.
pub(crate) fn parallel_map_ordered<T, R, C, F, P>(
    items: &[T],
    is_cancelled: C,
    work: F,
    on_progress: P,
) -> Option<Vec<R>>
where
    T: Sync,
    R: Send + Sync,
    C: Fn() -> bool + Sync,
    F: Fn(&T) -> R + Sync,
    P: Fn(usize, &T) + Sync,
{
    // Conversion keeps its existing limit independently of the analysis
    // scheduler. The desktop pauses playback before converting a batch.
    let workers = std::thread::available_parallelism()
        .map_or(4, usize::from)
        .saturating_sub(1);
    let completed = AnalysisPool::new(workers, workers).map_completed(
        items,
        &is_cancelled,
        |item| Some(work(item)),
        on_progress,
    );
    (items.is_empty() || (!is_cancelled() && completed.len() == items.len())).then_some(completed)
}

#[cfg(test)]
#[path = "../../tests/unit/commands/batch.rs"]
mod tests;
