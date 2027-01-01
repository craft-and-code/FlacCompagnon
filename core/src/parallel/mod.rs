//! Scheduling for file analysis and the AAC/MP3 alignment searches.
#[cfg(not(target_arch = "wasm32"))]
mod native;
#[cfg(not(target_arch = "wasm32"))]
pub(crate) use native::{sweep, with_worker};
#[cfg(not(target_arch = "wasm32"))]
pub use native::{AnalysisPool, Playback, ANALYSIS};

// The browser already runs its decoder in a Web Worker. It cannot spawn
// native threads or wait for another worker on a condition variable.
#[cfg(target_arch = "wasm32")]
pub(crate) fn sweep<T, R, I: Iterator<Item = T>>(
    _: usize,
    _: &dyn Fn() -> bool,
    chunks: impl FnOnce(usize) -> I,
    run: impl Fn(T) -> Option<R>,
) -> Option<Vec<R>> {
    chunks(1).map(run).collect()
}
