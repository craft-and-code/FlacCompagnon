//! Select measurements from the decoded source profile, independent of extension.
use crate::analysis::detections::Detections;
use crate::{AnalysisKind, AnalysisSelection, FileAnalysis};
use aede_audio::native::Decoder;
use std::path::Path;

pub(super) fn probe(
    path: &Path,
    selection: AnalysisSelection,
    dsd: bool,
) -> Result<Option<Decoder>, aede_audio::native::Error> {
    if dsd || !selection.audio() {
        Ok(None)
    } else {
        Decoder::open(path)
    }
}

pub(super) fn analyze(
    path: &Path,
    source: Decoder,
    result: &mut FileAnalysis,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) {
    let info = source.info();
    result.format = info.kind.label().into();
    result.codec = Some(info.kind.label().into());
    result.sample_rate = info.sample_rate;
    result.channels = info.channels;
    result.declared_bits = info.bits;
    result.duration_secs = info.frames.unwrap_or(0) as f64 / f64::from(info.sample_rate);
    // The shared reader publishes a width only for lossless integer PCM.
    // A hybrid base stream, Musepack and float sources have no such evidence.
    let applicable = selection.native_pcm(info.bits.is_some());
    if cancelled() {
        result.error = Some("decode error: cancelled".into());
    } else if applicable.audio() {
        match crate::decode::additional::analyze(path, source, applicable, cancelled) {
            Ok(outcome) => {
                super::measurements::finish_pcm(
                    path,
                    outcome,
                    crate::decode::PacketStats::default(),
                    result,
                    applicable,
                    cancelled,
                );
            }
            Err(error) => result.error = Some(error.to_string()),
        }
    }
    result.bitrate_kbps = super::record::bitrate_kbps(result.size_bytes, result.duration_secs);
    result.restrict_to(applicable);
    if selection.enabled(AnalysisKind::Authenticity)
        && !applicable.enabled(AnalysisKind::Authenticity)
        && !result.detections.lossy
    {
        result.detections = Detections::not_analyzed();
        result.detections.detail = "Signal measurements use decoded PCM. Original integer bit-depth and full authenticity checks are unavailable for this codec profile.".into();
    }
}
