//! Map decoded measurements and requested authenticity evidence into a record.
use crate::analysis::{detections, lossy, spectrum};
use crate::decode;
use crate::dsd as dsd_format;
use crate::types::FileAnalysis;
use crate::{AnalysisKind, AnalysisSelection};
#[cfg(not(target_arch = "wasm32"))]
use std::path::Path;

#[cfg(not(target_arch = "wasm32"))]
/// Run the same requested checks and quality rules for all PCM decoders.
pub(super) fn finish_pcm(
    path: &Path,
    outcome: decode::DecodeOutcome,
    packets: decode::PacketStats,
    result: &mut FileAnalysis,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) {
    let bits = outcome.declared_bits;
    let search = || {
        super::transcode::detect_with_depth(
            path,
            bits,
            &Default::default(),
            &Default::default(),
            cancelled,
        )
    };
    finish_with_search(outcome, packets, result, selection, cancelled, Ok(search));
}

pub(super) fn finish_with_search(
    outcome: decode::DecodeOutcome,
    packets: decode::PacketStats,
    result: &mut FileAnalysis,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
    search: Result<impl FnOnce() -> super::transcode::SearchResult, crate::transcode::LatticeSkip>,
) {
    use crate::transcode::{supported_rate_khz, LatticeSkip};

    let check = selection.enabled(AnalysisKind::Authenticity)
        && !outcome.codec.as_deref().is_some_and(lossy::is_lossy_codec);
    // Zero PCM has no codec grid. Preserve the neutral result without
    // decoding the file again or manufacturing a measured score.
    let silent = check && outcome.analyzer.is_digital_silence();
    let transcoded = (check && !silent).then(|| {
        // Avoid allocating a second, whole-track decode for untabulated rates.
        if supported_rate_khz(outcome.sample_rate).is_none() {
            return Err(LatticeSkip::UnsupportedRate(outcome.sample_rate));
        }
        let search = search?;
        super::stage::enter(super::stage::Stage::TranscodingSearch);
        search()
    });
    if matches!(transcoded, Some(Err(LatticeSkip::Cancelled))) || cancelled() {
        result.error = Some("decode error: cancelled".into());
        return;
    }
    let signatures = transcoded
        .as_ref()
        .and_then(|res| res.as_ref().ok())
        .and_then(|(_, s)| *s);
    let evidence = transcoded.map(|r| r.map(|(e, _)| e));
    let dsd_heritage = apply_outcome(outcome, result, evidence, packets);
    if let Some(signatures) = signatures.filter(|_| result.detections.transcoding) {
        result.detections.transcode_signatures = Some(signatures);
        result
            .detections
            .detail
            .push_str(&format!(". Signature evidence — {}.", signatures.label()));
    }
    if silent {
        result.detections = detections::Detections::digital_silence();
    } else if check {
        result.badge = super::hires_badge(result, dsd_heritage);
    }
}

/// Fold a successful decode into `result`, and return the DSD-heritage rise
/// (in dB) if the ultrasonic content shows one.
fn apply_outcome(
    outcome: decode::DecodeOutcome,
    result: &mut FileAnalysis,
    transcoded: Option<crate::transcode::LatticeResult>,
    packets: decode::PacketStats,
) -> Option<f32> {
    result.format = outcome.format;
    result.codec = outcome.codec;
    result.sample_rate = outcome.sample_rate;
    result.channels = outcome.channels;
    result.declared_bits = outcome.declared_bits;
    result.duration_secs = outcome.duration_secs;

    let summary = outcome
        .analyzer
        .finish(outcome.sample_rate, outcome.declared_bits);

    apply_signal(result, &summary);
    let audio_duration = packets.untrimmed_frames as f64 / f64::from(outcome.sample_rate);
    let audio_bitrate = super::record::bitrate_kbps(packets.audio_bytes, audio_duration);
    result.bitrate_kbps = audio_bitrate;
    result.lossy_bandwidth_checked = lossy::supports_bandwidth_check(result.codec.as_deref());
    result.lossy_bandwidth_hint = lossy::bandwidth_hint(result, &summary, audio_bitrate);
    result.band_edge = band_edge(result, &summary);
    // The *old* detector's `summary.requant_rate` is no longer surfaced: it
    // came from the spectral machinery this rewrite replaced. What the column
    // shows now is the lattice search's own score.
    // Borrowed, not consumed: `classify` needs the same value below, and
    // `LatticeResult` carries a `String` in its error case so it is not `Copy`.
    result.lattice_score = transcoded
        .as_ref()
        .and_then(|r| r.as_ref().ok())
        .map(|e| e.likelihood as f32);
    // Bounded event lists are cheap to copy; classification still borrows
    // the complete summary below.
    result.discontinuities = summary.discontinuities.clone();
    result.bit_depth_evidence = summary.bit_depth_evidence;

    let real_bits = match (outcome.declared_bits, summary.real_bit_depth) {
        (Some(_), Some(real)) => {
            result.real_bit_depth = Some(real);
            Some(real)
        }
        _ => None,
    };
    // `transcoded` is handed in — see the call site for why. An `Err` there
    // means "no answer" (unsupported rate, too short, undecodable), never
    // "clean": an un-run test must leave the flag down and say why, which is
    // what carrying the reason all the way here buys.
    let transcoded = transcoded?;
    result.detections = detections::classify(
        &summary,
        outcome.sample_rate,
        outcome.declared_bits,
        real_bits,
        transcoded,
    );

    dsd_format::dsd_heritage_check(
        &summary.spectrum_db,
        outcome.sample_rate,
        summary.fft_size(),
    )
}

/// The edge a bitrate estimate reads, or `None` when there is no spectrum or
/// nothing but silence in it.
fn band_edge(
    result: &FileAnalysis,
    summary: &crate::analysis::analyzer::AnalysisSummary,
) -> Option<spectrum::BandEdge> {
    // The bandwidth hint reads its cutoff at a higher floor that ignores weak
    // AAC residue; when it found one, that is the edge to judge.
    let hz = result
        .lossy_bandwidth_hint
        .as_ref()
        .map(|hint| hint.cutoff_hz)
        .or(result.cutoff_hz)
        .filter(|hz| *hz > 0.0 && !summary.digital_silence)?;
    let fft_size = summary.fft_size();
    let drop_db = spectrum::edge_drop(&summary.spectrum_db, result.sample_rate, fft_size, hz);
    Some(spectrum::BandEdge { hz, drop_db })
}

/// Both PCM and decoded DSD report levels and channel evidence on decoded frames.
pub(super) fn apply_signal(
    result: &mut FileAnalysis,
    summary: &crate::analysis::analyzer::AnalysisSummary,
) {
    result.samples_per_channel = summary.samples_per_channel;
    // A spectrum with no energy has no cutoff. A measured rolloff of 0 Hz
    // still describes a signal with energy at DC.
    let rolloff_hz = summary.spectral_rolloff_85_hz;
    result.cutoff_hz = rolloff_hz.map(|_| summary.cutoff_hz);
    result.cutoff_ratio = rolloff_hz.map(|_| summary.cutoff_ratio);
    result.spectral_rolloff_85_hz = rolloff_hz;
    result.rms_dbfs = summary.rms_dbfs;
    result.crest_factor_db = summary.crest_factor_db;
    result.noise_floor = summary.noise_floor;
    result.clipping = summary.clipping.clone();
    result.pcm_range = summary.pcm_range;
    result.dr_db = summary.dr_db;
    result.integrated_lufs = summary.integrated_lufs;
    result.loudness_peaks = summary.loudness_peaks;
    result.loudness_range_lu = summary.loudness_range_lu;
    result.stereo_balance = summary.stereo_balance;
    result.stereo_side_mid = summary.stereo_side_mid;
    result.stereo_mid_side_energy = summary.stereo_mid_side_energy;
    result.high_frequency_stereo = summary.high_frequency_stereo;
    // At most 32 means; retain the summary for classification below.
    result.dc_offset = summary.dc_offset.clone();
    result.local_phase = summary.local_phase;
    result.fake_stereo = (result.channels >= 2 && summary.samples_per_channel.is_some())
        .then_some(summary.fake_stereo);
    if result.channels == 2 {
        result.phase_correlation = summary.phase_correlation;
        result.phase_inverted = summary.phase_correlation.map(|_| summary.phase_inverted);
    }
}
