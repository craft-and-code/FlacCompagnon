//! Scheduling for file analysis and the AAC/MP3 alignment searches.
mod native;
pub(crate) use native::{sweep, with_worker};
pub use native::{AnalysisPool, Playback, ANALYSIS};
