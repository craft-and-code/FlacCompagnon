//! Machinery shared by the long-running batch commands (analysis and
//! spectrogram rendering): the cancellation flag, the progress event payload,
//! and turning what the user dropped into an actual list of audio files.
//!
//! It lives apart from both because it belongs to neither: putting it in
//! `analysis` would make `spectrograms` import from a sibling for no reason
//! other than history.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::OnceLock;

use serde::Serialize;

pub(crate) use flaccompagnon_core::{display_root, gather_targets};

/// Set when the user requests cancellation of the in-progress batch. Only one
/// long-running operation runs at a time (the UI enforces this), so a single
/// global flag is sufficient.
pub(crate) static CANCEL: AtomicBool = AtomicBool::new(false);

/// Clear the flag at the start of a batch. Without this, a batch started
/// right after a cancelled one would see the stale `true` and stop at once.
pub(crate) fn reset_cancel() {
    CANCEL.store(false, Ordering::SeqCst);
}

pub(crate) fn cancelled() -> bool {
    CANCEL.load(Ordering::SeqCst)
}

/// Progress event payload emitted during long-running operations.
#[derive(Clone, Serialize)]
pub(crate) struct Progress {
    pub current: usize,
    pub total: usize,
    pub file: String,
}

/// Request cancellation of the running analysis / spectrogram batch. The loops
/// check this between files and stop at the next boundary.
#[tauri::command]
pub fn cancel_task() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// How many worker threads to run over `total` items: one per CPU core minus
/// one (so the UI thread still gets scheduled on a busy machine), at least
/// one, and never more than there are items to do.
fn worker_count(total: usize) -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .saturating_sub(1)
        .max(1)
        .min(total)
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
    let completed =
        parallel_map_completed(items, &is_cancelled, |item| Some(work(item)), on_progress);
    (items.is_empty() || (!is_cancelled() && completed.len() == items.len())).then_some(completed)
}

/// Return completed work in input order. A worker that interrupts an item
/// returns `None` so it neither fills a slot nor advances completion.
pub(crate) fn parallel_map_completed<T, R, C, F, P>(
    items: &[T],
    is_cancelled: C,
    work: F,
    on_progress: P,
) -> Vec<R>
where
    T: Sync,
    R: Send + Sync,
    C: Fn() -> bool + Sync,
    F: Fn(&T) -> Option<R> + Sync,
    // `done` is 1-based: how many items have finished, this one included.
    P: Fn(usize, &T) + Sync,
{
    let total = items.len();
    // Workers pull the next index off a shared counter rather than being handed
    // a fixed slice each: with per-file times varying by an order of magnitude,
    // a static split would leave most threads idle waiting for one straggler.
    let next = AtomicUsize::new(0);
    let completed = AtomicUsize::new(0);
    let slots: Vec<OnceLock<R>> = (0..total).map(|_| OnceLock::new()).collect();

    std::thread::scope(|s| {
        for _ in 0..worker_count(total) {
            s.spawn(|| loop {
                if is_cancelled() {
                    break;
                }
                let i = next.fetch_add(1, Ordering::SeqCst);
                if i >= total {
                    break;
                }
                if let Some(result) = work(&items[i]) {
                    let _ = slots[i].set(result);
                    let done = completed.fetch_add(1, Ordering::SeqCst) + 1;
                    on_progress(done, &items[i]);
                }
            });
        }
    });

    slots.into_iter().filter_map(OnceLock::into_inner).collect()
}

#[cfg(test)]
#[path = "../../tests/unit/commands/batch.rs"]
mod tests;
