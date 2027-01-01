//! DSD (Direct Stream Digital) support.
//!
//! Two genuinely separate jobs, one per file:
//!
//! * [`container`] — **exact** parsing of DSF (Sony) and DFF (Philips DSDIFF)
//!   headers: magic bytes, sample rate, channel count, sample count, DST
//!   compression flag. Byte-level format work, testable against a handcrafted
//!   header, with no notion of audio content.
//! * [`spectral`] — **calibrated heuristics** over an already-decoded spectrum:
//!   spotting DSD that was converted from a PCM source ("fake DSD"), and the
//!   mirror case of hi-res PCM that came from a DSD master. Signal processing
//!   with measured thresholds, no notion of file layout.
//!
//! They were one 400-line file until the two halves were told apart; nothing
//! in the first half calls anything in the second. Both are re-exported here,
//! so callers keep writing `core::dsd::parse` / `core::dsd::DsdInfo`.

#[cfg(not(target_arch = "wasm32"))]
pub mod container;
pub mod spectral;

#[cfg(not(target_arch = "wasm32"))]
pub use container::{parse, DsdInfo, DSD64_RATE};
pub use spectral::{dsd_heritage_check, pcm_source_check, PcmSourceCheck, PCM_CLIFF_DB};

// Saved reports already use this badge suffix to identify header-only results.
pub(crate) const HEADER_ONLY_BADGE_SUFFIX: &str = " (unverified)";

pub(crate) fn unverified_content() -> crate::Detections {
    let mut detections = crate::Detections::not_analyzed();
    detections.detail =
        "DSD header verified. Content analysis is unavailable for this source profile.".into();
    detections
}

impl crate::FileAnalysis {
    /// Whether only the DSD container was checked, including in older reports.
    pub fn is_dsd_header_only(&self) -> bool {
        self.badge.as_deref().is_some_and(|badge| {
            badge.starts_with("DSD") && badge.ends_with(HEADER_ONLY_BADGE_SUFFIX)
        })
    }
}

#[cfg(not(target_arch = "wasm32"))]
/// Exact cached coordinates, revalidated against the retained SACD TOC.
pub use aede_audio::dsd::sacd::Selection as SacdSelection;
