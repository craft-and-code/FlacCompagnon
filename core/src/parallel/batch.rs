//! Feed a dynamic queue of files to the shared budget. Slots keep input
//! order for reports even when short tracks finish before earlier ones.
use super::{AnalysisPool, CURRENT};
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Mutex, OnceLock,
};

impl AnalysisPool {
    /// Return completed items in input order. Cancelled items do not count
    /// towards progress; completion callbacks run in ascending count order.
    pub fn map_completed<T: Sync, R: Send + Sync>(
        &self,
        items: &[T],
        cancelled: impl Fn() -> bool + Sync,
        work: impl Fn(&T) -> Option<R> + Sync,
        progress: impl Fn(usize, &T) + Sync,
    ) -> Vec<R> {
        // An embedding host can submit a folder from an existing file job.
        // Waiting for a second batch here would deadlock a one-slot pool.
        if CURRENT.with(|slot| slot.borrow().is_some()) {
            let mut out = Vec::new();
            for item in items {
                if cancelled() {
                    break;
                }
                if let Some(result) = work(item) {
                    out.push(result);
                    progress(out.len(), item);
                }
            }
            return out;
        }
        let next = AtomicUsize::new(0);
        let done = Mutex::new(0);
        let results: Vec<_> = (0..items.len()).map(|_| OnceLock::new()).collect();
        let worker = || {
            while !cancelled() {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(item) = items.get(i) else { break };
                let Some(result) =
                    self.run(&cancelled, || if cancelled() { None } else { work(item) })
                else {
                    break;
                };
                if let Some(value) = result {
                    let _ = results[i].set(value);
                    let mut count = done.lock().unwrap_or_else(|e| e.into_inner());
                    *count += 1;
                    progress(*count, item);
                }
            }
        };
        std::thread::scope(|scope| {
            for _ in 1..self.0.idle.min(items.len()) {
                scope.spawn(worker);
            }
            worker();
        });
        results
            .into_iter()
            .filter_map(OnceLock::into_inner)
            .collect()
    }
}
