//! Spreadsheet-safe CSV serialization of analysis reports.
//! Keep the fixed header and its positional row encoding together so changes
//! can be reviewed against existing spreadsheet column positions.

use super::phase;
use crate::analysis::stereo::StereoSideMid;
use crate::{AnalysisKind, AnalysisSelection, FileAnalysis, FlacMd5Status, FolderReport};

/// Default file name suggested when saving a report.
pub const CSV_FILE_NAME: &str = "FlacCompagnon.csv";

const TRACK_MEASUREMENT_COLUMNS: [&str; 13] = [
    "samples_per_channel",
    "pcm_min",
    "pcm_max",
    "raw_pcm_peak",
    "stereo_side_to_mid_db",
    "stereo_side_mid_state",
    "stereo_mid_energy",
    "stereo_side_energy",
    "noise_floor_dbfs",
    "est_bitrate_kbps",
    "est_bitrate_basis",
    "transcode_signatures",
    "aac_confidence",
];

/// Build CSV with a fixed column order and the tracks in the supplied report order.
///
/// Append columns so existing spreadsheet imports keep their field positions.
pub fn build_csv(report: &FolderReport) -> String {
    let mut out = String::new();
    out.push_str(
        "file,format,codec,badge,bitrate_kbps,sample_rate,declared_bits,real_bit_depth,\
         duration_s,size_bytes,status,upscaling,upsampling,transcoding,lattice_score,cutoff_hz,\
         cutoff_ratio,channels,fake_stereo,phase_correlation,phase_inverted,clipped,clip_events,peak_dbfs,true_peak_dbtp,integrated_lufs,max_momentary_lufs,momentary_max_start_s,max_short_term_lufs,short_term_max_start_s,loudness_range_lu,dr_db,rms_dbfs,crest_factor_db,\
         md5,bit_depth_method,stored_bits,balance_right_minus_left_db,balance_silent_channel,hf_side_to_mid_db,hf_reference_side_to_mid_db,hf_narrowed_block_fraction,hf_stereo_narrowed,suspected_clicks,suspected_dropouts,click_locations,dropout_locations,modified_unix,dc_offset_max_abs,dc_offset_channel_means,",
    );
    out.push_str(&phase::headers().join(","));
    let album_values = crate::album_loudness::integrated_by_source(&report.files);
    let album_values = (!album_values.is_empty()).then_some(&album_values);
    out.push_str(",spectral_rolloff_85_hz,file_md5,file_crc32,album_integrated_lufs,");
    out.push_str(&TRACK_MEASUREMENT_COLUMNS.join(","));
    out.push('\n');
    for f in &report.files {
        let md5 = f
            .flac_md5
            .as_ref()
            .map(|m| match m {
                FlacMd5Status::NoSignature => "none",
                FlacMd5Status::Present => "present",
                FlacMd5Status::Match => "ok",
                FlacMd5Status::Mismatch => "mismatch",
                FlacMd5Status::Error(_) => "error",
            })
            .unwrap_or("");
        use crate::analysis::stereo::StereoBalance;
        let (balance_db, silent_channel) = match f.stereo_balance {
            Some(StereoBalance::Measured {
                right_minus_left_db,
            }) => (format!("{right_minus_left_db:.2}"), ""),
            Some(StereoBalance::LeftSilent) => (String::new(), "left"),
            Some(StereoBalance::RightSilent) => (String::new(), "right"),
            None => (String::new(), ""),
        };
        let (
            hf_side_to_mid_db,
            hf_reference_side_to_mid_db,
            hf_narrowed_block_fraction,
            hf_stereo_narrowed,
        ) = match f.high_frequency_stereo {
            Some(measurement) => (
                format!("{:.2}", measurement.side_to_mid_db),
                format!("{:.2}", measurement.reference_side_to_mid_db),
                format!("{:.3}", measurement.narrowed_block_fraction),
                measurement.narrowed.to_string(),
            ),
            None => (String::new(), String::new(), String::new(), String::new()),
        };
        let selected = f.analyses_run.as_ref().map_or_else(
            || Ok(AnalysisSelection::all()),
            AnalysisSelection::from_names,
        );
        let checked = |kind| f.error.is_none() && selected.as_ref().is_ok_and(|s| s.enabled(kind));
        let header_only = f
            .badge
            .as_deref()
            .is_some_and(|badge| badge.ends_with(crate::dsd::HEADER_ONLY_BADGE_SUFFIX));
        let detections = &f.detections;
        let auth = checked(AnalysisKind::Authenticity)
            && !header_only
            && detections.summary != "Not analyzed";
        let lattice_score = f
            .lattice_score
            .filter(|v| auth && v.is_finite() && !detections.is_digital_silence());
        // A missing score cannot clear a file. Retain positive findings from
        // legacy reports that recorded the verdict without the score.
        let transcoding = (auth && (detections.transcoding || lattice_score.is_some()))
            .then_some(detections.transcoding);
        // Header-only rows can have the same default counters as measured
        // silence. Older reports may contain a peak without PCM extrema.
        let clip = checked(AnalysisKind::Clipping)
            .then_some(&f.clipping)
            .filter(|c| {
                f.pcm_range.is_some()
                    || c.peak > 0.0
                    || c.clipped_samples > 0
                    || f.detections.is_digital_silence()
            });
        let peak = |db: f32| {
            if clip.is_some() && db.is_finite() {
                format!("{db:.2}")
            } else {
                String::new()
            }
        };
        let events = f.discontinuities.as_ref();
        let clicks = events
            .filter(|_| checked(AnalysisKind::Clicks))
            .map(|d| &d.clicks);
        let gaps = events
            .filter(|_| checked(AnalysisKind::Dropouts))
            .map(|d| &d.dropouts);
        let mut row = vec![
            csv_text(&f.file_name),
            csv_text(&f.format),
            csv_text(f.codec.as_deref().unwrap_or_default()),
            csv_text(f.badge.as_deref().unwrap_or_default()),
            opt(f.bitrate_kbps),
            f.sample_rate.to_string(),
            opt(f.declared_bits),
            opt(f.real_bit_depth),
            format!("{:.3}", f.duration_secs),
            f.size_bytes.to_string(),
            csv_text(if header_only {
                "Not analyzed"
            } else {
                detections.display_status()
            }),
            opt(auth.then_some(detections.upscaling)),
            opt(auth.then_some(detections.upsampling)),
            opt(transcoding),
            lattice_score.map(|v| format!("{v:.4}")).unwrap_or_default(),
            f.cutoff_hz.map(|v| format!("{v:.0}")).unwrap_or_default(),
            f.cutoff_ratio
                .map(|v| format!("{v:.3}"))
                .unwrap_or_default(),
            f.channels.to_string(),
            opt(f.fake_stereo),
            f.phase_correlation
                .map(|v| format!("{v:.3}"))
                .unwrap_or_default(),
            opt(f.phase_inverted),
            opt(clip.map(|c| c.clipped)),
            opt(clip.map(|c| c.clip_events)),
            peak(f.clipping.peak_dbfs),
            peak(f.clipping.true_peak_dbtp),
            f.integrated_lufs
                .map(|v| format!("{v:.1}"))
                .unwrap_or_default(),
            opt(f.loudness_peaks.and_then(|p| p.momentary).map(|p| p.lufs)),
            opt(f
                .loudness_peaks
                .and_then(|p| p.momentary)
                .map(|p| p.start_secs)),
            opt(f.loudness_peaks.and_then(|p| p.short_term).map(|p| p.lufs)),
            opt(f
                .loudness_peaks
                .and_then(|p| p.short_term)
                .map(|p| p.start_secs)),
            f.loudness_range_lu
                .map(|v| format!("{v:.1}"))
                .unwrap_or_default(),
            f.dr_db.map(|v| format!("{v:.1}")).unwrap_or_default(),
            f.rms_dbfs.map(|v| format!("{v:.2}")).unwrap_or_default(),
            f.crest_factor_db
                .map(|v| format!("{v:.2}"))
                .unwrap_or_default(),
            md5.to_string(),
            f.bit_depth_evidence
                .map(|e| match e.method {
                    crate::analysis::bitdepth::BitDepthMethod::Stored => "Stored",
                    crate::analysis::bitdepth::BitDepthMethod::NarrowGrid => "NarrowGrid",
                })
                .unwrap_or("")
                .to_string(),
            opt(f.bit_depth_evidence.map(|e| e.stored_bits)),
            balance_db,
            silent_channel.to_string(),
            hf_side_to_mid_db,
            hf_reference_side_to_mid_db,
            hf_narrowed_block_fraction,
            hf_stereo_narrowed,
            opt(clicks.map(|v| v.count)),
            opt(gaps.map(|v| v.count)),
            discontinuity_locations(clicks),
            discontinuity_locations(gaps),
            opt(f.modified_unix),
            f.dc_offset
                .as_ref()
                .map(|dc| dc.max_abs.to_string())
                .unwrap_or_default(),
            f.dc_offset
                .as_ref()
                .map(|dc| {
                    dc.channel_means
                        .iter()
                        .map(ToString::to_string)
                        .collect::<Vec<_>>()
                        .join(";")
                })
                .unwrap_or_default(),
        ];
        row.extend(phase::values(f.local_phase.as_ref()));
        row.push(
            f.spectral_rolloff_85_hz
                .map(|v| format!("{v:.2}"))
                .unwrap_or_default(),
        );
        row.push(csv_text(f.file_md5.as_deref().unwrap_or_default()));
        row.push(csv_text(f.file_crc32.as_deref().unwrap_or_default()));
        row.push(
            album_values
                .and_then(|values| {
                    values.get(std::path::Path::new(&f.path)).or_else(|| {
                        std::path::absolute(&f.path)
                            .ok()
                            .and_then(|p| values.get(&p))
                    })
                })
                .map(|v| format!("{v:.1}"))
                .unwrap_or_default(),
        );
        row.extend(track_measurements(f, checked, transcoding == Some(true)));
        out.push_str(&row.join(","));
        out.push('\n');
    }
    out
}

fn track_measurements(
    file: &FileAnalysis,
    checked: impl Fn(AnalysisKind) -> bool,
    transcoding_detected: bool,
) -> [String; TRACK_MEASUREMENT_COLUMNS.len()] {
    if file.error.is_some() {
        return Default::default();
    }

    let range = file.pcm_range.filter(|range| {
        checked(AnalysisKind::Clipping)
            && range.min.is_finite()
            && range.max.is_finite()
            && range.min <= range.max
    });
    let stereo = file.channels == 2 && checked(AnalysisKind::Stereo);
    let ratio = file.stereo_side_mid.filter(|_| stereo);
    let (ratio_db, ratio_state) = match ratio {
        Some(StereoSideMid::Measured { side_to_mid_db }) if side_to_mid_db.is_finite() => {
            (format!("{side_to_mid_db:.2}"), "measured")
        }
        Some(StereoSideMid::MidOnly) => (String::new(), "mid_only"),
        Some(StereoSideMid::SideOnly) => (String::new(), "side_only"),
        _ => (String::new(), ""),
    };
    let energy = file.stereo_mid_side_energy.filter(|_| stereo);
    let power = |value: &f64| value.is_finite() && *value >= 0.0;
    let noise = file
        .noise_floor
        .filter(|_| checked(AnalysisKind::NoiseFloor))
        .and_then(|noise| noise.estimate_dbfs)
        .filter(|dbfs| dbfs.is_finite());
    let signatures = file
        .detections
        .transcode_signatures
        .filter(|_| transcoding_detected);
    let bitrate_estimate = file
        .bitrate_estimate
        .filter(|_| checked(AnalysisKind::Spectrum));
    [
        opt(file.samples_per_channel.filter(|&count| count > 0)),
        opt(range.map(|range| range.min)),
        opt(range.map(|range| range.max)),
        opt(range.map(|range| range.min.abs().max(range.max.abs()))),
        ratio_db,
        ratio_state.into(),
        opt(energy.map(|energy| energy.mid).filter(power)),
        opt(energy.map(|energy| energy.side).filter(power)),
        noise.map(|dbfs| format!("{dbfs:.2}")).unwrap_or_default(),
        opt(bitrate_estimate.map(|estimate| estimate.kbps)),
        opt(bitrate_estimate.map(|estimate| estimate.basis.name())),
        opt(signatures.map(|s| s.codecs())),
        opt(signatures.and_then(|s| s.aac).map(|a| a.name())),
    ]
}

fn discontinuity_locations(
    summary: Option<&crate::analysis::discontinuities::EventSummary>,
) -> String {
    summary
        .map(|s| {
            s.events
                .iter()
                .map(|event| {
                    format!(
                        "ch{}@{:.6}s/{:.6}s",
                        event.channel, event.start_secs, event.duration_secs
                    )
                })
                .collect::<Vec<_>>()
                .join(";")
        })
        .unwrap_or_default()
}

// Imported reports and file names are untrusted text. Spreadsheet programs
// interpret leading operators even inside quoted CSV fields; an apostrophe
// keeps those cells textual while numeric measurement columns remain numeric.
fn csv_text(s: &str) -> String {
    let dangerous = matches!(s.chars().next(), Some('\t' | '\r' | '\n'))
        || matches!(s.trim_start().chars().next(), Some('=' | '+' | '-' | '@'));
    if dangerous {
        csv_escape(&format!("'{s}"))
    } else {
        csv_escape(s)
    }
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn opt<T: std::fmt::Display>(v: Option<T>) -> String {
    v.map(|x| x.to_string()).unwrap_or_default()
}

#[cfg(test)]
#[path = "../../tests/unit/report/csv.rs"]
mod tests;
