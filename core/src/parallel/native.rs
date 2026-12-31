//! One compute budget for file workers and the alignment sweeps they run.
//! The calling thread always does useful work. Nested searches only borrow
//! idle slots, so a full batch can never wait on itself for a helper.

use std::{
    cell::RefCell,
    sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard},
    time::Duration,
};

#[path = "batch.rs"]
mod batch;

/// Shared native analysis scheduler used by the desktop, CLI and direct scans.
pub static ANALYSIS: LazyLock<AnalysisPool> = LazyLock::new(|| {
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    AnalysisPool::adaptive(cores)
});

struct State {
    busy: usize,
    playing: usize,
}

struct Budget {
    idle: usize,
    playback: usize,
    state: Mutex<State>,
    changed: Condvar,
}

/// A limit shared by every batch and codec search using this pool.
#[derive(Clone)]
pub struct AnalysisPool(Arc<Budget>);

enum Worker {
    File(AnalysisPool),
    Search,
}

thread_local! {
    static CURRENT: RefCell<Option<Worker>> = const { RefCell::new(None) };
}

impl Worker {
    fn enter<R>(self, work: impl FnOnce() -> R) -> R {
        struct Restore(Option<Worker>);
        impl Drop for Restore {
            fn drop(&mut self) {
                CURRENT.with(|slot| slot.replace(self.0.take()));
            }
        }
        let _restore = Restore(CURRENT.with(|slot| slot.replace(Some(self))));
        work()
    }
}

/// Reserves audio headroom until the native transport pauses or closes.
#[must_use]
pub struct Playback {
    pool: AnalysisPool,
}

impl Drop for Playback {
    fn drop(&mut self) {
        self.pool.state().playing -= 1;
        self.pool.0.changed.notify_all();
    }
}

struct Slots<'a> {
    pool: &'a AnalysisPool,
    count: usize,
}
impl Drop for Slots<'_> {
    fn drop(&mut self) {
        if self.count != 0 {
            self.pool.state().busy -= self.count;
            self.pool.0.changed.notify_all();
        }
    }
}

impl AnalysisPool {
    fn adaptive(cores: usize) -> Self {
        // Only give up a compute slot while the native player needs it.
        // The OS remains free to schedule audio on any available core.
        Self::new(cores, cores.saturating_sub(1))
    }

    /// Build a separate budget for a host that manages its own CPU allocation.
    /// Both limits include the calling worker and are clamped to at least one.
    pub fn new(idle: usize, playback: usize) -> Self {
        Self(Arc::new(Budget {
            idle: idle.max(1),
            playback: playback.min(idle).max(1),
            state: Mutex::new(State {
                busy: 0,
                playing: 0,
            }),
            changed: Condvar::new(),
        }))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn limit(&self, state: &State) -> usize {
        if state.playing == 0 {
            self.0.idle
        } else {
            self.0.playback
        }
    }

    /// Current compute limit, including helpers working on the same file.
    pub fn thread_limit(&self) -> usize {
        self.limit(&self.state())
    }

    /// Maximum number of files that can be processed simultaneously.
    pub fn workers(&self, total: usize) -> usize {
        self.thread_limit().min(total)
    }

    /// Call on the transport owner thread, never in the device callback.
    pub fn playback(&self) -> Playback {
        self.state().playing += 1;
        Playback { pool: self.clone() }
    }

    // Files ask for a new slot. Before a sweep, a running file must also
    // respect a lower playback limit, but already owns one of the slots.
    fn admit(&self, cancelled: &dyn Fn() -> bool, has_slot: bool) -> bool {
        let held = usize::from(has_slot);
        let mut state = self.state();
        while state.busy - held >= self.limit(&state) {
            // Yield our slot only while asleep. Restore it before calling
            // external code, so unwinding or cancellation can release it once.
            state.busy -= held;
            (state, _) = self
                .0
                .changed
                .wait_timeout_while(state, Duration::from_millis(50), |s| {
                    s.busy >= self.limit(s)
                })
                .unwrap_or_else(|e| e.into_inner());
            state.busy += held;
            if state.busy - held >= self.limit(&state) {
                // External cancellation does not notify our condition variable.
                // A callback may query this pool, so it must run unlocked.
                drop(state);
                if cancelled() {
                    return false;
                }
                state = self.state();
            }
        }
        state.busy += 1 - held;
        true
    }

    fn helpers(&self, requested: usize) -> Slots<'_> {
        let mut state = self.state();
        let spare = self.limit(&state).saturating_sub(state.busy).min(requested);
        state.busy += spare;
        Slots {
            pool: self,
            count: spare,
        }
    }

    fn run<R>(&self, cancelled: &dyn Fn() -> bool, work: impl FnOnce() -> R) -> Option<R> {
        if !self.admit(cancelled, false) {
            return None;
        }
        let _slot = Slots {
            pool: self,
            count: 1,
        };
        Some(Worker::File(self.clone()).enter(work))
    }
}

/// Standalone scans borrow a slot too. A batch worker already owns one.
pub(crate) fn with_worker<R>(cancelled: &dyn Fn() -> bool, work: impl FnOnce() -> R) -> Option<R> {
    if CURRENT.with(|slot| slot.borrow().is_some()) {
        Some(work())
    } else {
        ANALYSIS.run(cancelled, work)
    }
}

/// Split the sweep only after reserving its helpers. Join in offset order
/// to preserve both tie-breaking and the MP3 contrast profile.
pub(crate) fn sweep<T: Send, R: Send, I: Iterator<Item = T>>(
    count: usize,
    cancelled: &dyn Fn() -> bool,
    chunks: impl FnOnce(usize) -> I,
    run: impl Fn(T) -> Option<R> + Sync,
) -> Option<Vec<R>> {
    with_worker(cancelled, || {
        let pool = CURRENT.with(|slot| match slot.borrow().as_ref() {
            Some(Worker::File(pool)) => Some(pool.clone()),
            _ => None,
        });
        // A callback invoked by a search already owns a slot. Waiting for
        // another one here would also block the caller joining this group.
        let Some(pool) = pool else {
            return chunks(1).map(run).collect();
        };
        if !pool.admit(cancelled, true) {
            return None;
        }
        let extra = pool.helpers(count.saturating_sub(1));
        let run = |job| Worker::Search.enter(|| run(job));
        let mut jobs = chunks(extra.count + 1);
        let Some(first) = jobs.next() else {
            return Some(Vec::new());
        };
        if extra.count == 0 {
            return Some(vec![run(first)?]);
        }
        std::thread::scope(|scope| {
            let run = &run;
            let handles: Vec<_> = jobs.map(|job| scope.spawn(move || run(job))).collect();
            let mut out = vec![run(first)?];
            for job in handles {
                out.push(
                    job.join()
                        .unwrap_or_else(|e| std::panic::resume_unwind(e))?,
                );
            }
            Some(out)
        })
    })?
}

#[cfg(test)]
#[path = "../../tests/unit/parallel.rs"]
mod tests;
