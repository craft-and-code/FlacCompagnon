//! The measurements of one track as labeled table rows.
//!
//! Keep the track's table definitions together so their coverage rules,
//! missing values and warning styles can be reviewed as one presentation.

use super::format::{clock, measured, number, rate, size, MISSING};
use flaccompagnon_core::analysis::bitrate_estimate::EstimateBasis;
use flaccompagnon_core::analysis::stereo::StereoBalance;
use flaccompagnon_core::decode::flac_md5::is_flac_stream;
use flaccompagnon_core::{FileAnalysis, FlacMd5Status};

/// One table row; `bad` marks the measurement behind a warning.
#[derive(Debug, PartialEq)]
pub(super) struct Row {
    pub label: String,
    pub value: String,
    pub bad: bool,
}

pub(super) struct Table {
    pub title: &'static str,
    pub rows: Vec<Row>,
}

pub(super) fn row(label: impl Into<String>, value: impl Into<String>, bad: bool) -> Row {
    Row {
        label: label.into(),
        value: value.into(),
        bad,
    }
}

fn ran(file: &FileAnalysis, check: &str) -> bool {
    file.analyses_run
        .as_ref()
        .is_none_or(|checks| checks.iter().any(|name| name == check))
}

/// The codec where the container leaves it open: `MP4 (ALAC)`. PCM is what
/// a WAV or AIFF is expected to hold, so naming it would add nothing.
pub(super) fn format_name(file: &FileAnalysis) -> String {
    match &file.codec {
        Some(codec) if !file.format.contains(codec.as_str()) && !codec.starts_with("PCM") => {
            format!("{} ({codec})", file.format)
        }
        _ => file.format.clone(),
    }
}

/// Effective against declared bits, for integer sources.
pub(super) fn bits(file: &FileAnalysis, between: &str) -> String {
    match (file.effective_depth_label(), file.declared_bits) {
        (Some(real), Some(declared)) => format!("{real}{between}{declared}"),
        _ => MISSING.into(),
    }
}

pub(super) fn file_table(file: &FileAnalysis) -> Table {
    let format = format_name(file);
    let format = if file.ext_mismatch {
        row("Format", format!("{format}, wrong extension"), true)
    } else {
        row("Format", format, false)
    };
    let known = |known: bool, value: String| if known { value } else { MISSING.into() };
    Table {
        title: "File",
        rows: vec![
            format,
            row(
                "Sample rate",
                known(file.sample_rate > 0, rate(file.sample_rate)),
                false,
            ),
            row(
                "Bit depth",
                file.declared_bits
                    .map_or(MISSING.into(), |bits| format!("{bits}-bit")),
                false,
            ),
            row(
                "Channels",
                known(file.channels > 0, file.channels.to_string()),
                false,
            ),
            row(
                "Length",
                known(file.duration_secs > 0.0, clock(file.duration_secs)),
                false,
            ),
            row(
                "Bitrate",
                file.bitrate_kbps
                    .map_or(MISSING.into(), |rate| format!("{rate} kbps")),
                false,
            ),
            row(
                "Est. bitrate",
                file.bitrate_estimate
                    .map_or(MISSING.into(), |estimate| format!("{} kbps", estimate.kbps)),
                lower_bitrate(file),
            ),
            row(
                "Size",
                known(file.size_bytes > 0, size(file.size_bytes)),
                false,
            ),
        ],
    }
}

/// Whether the audio is worth less than the bitrate the file has.
fn lower_bitrate(file: &FileAnalysis) -> bool {
    file.bitrate_estimate
        .is_some_and(|estimate| estimate.basis == EstimateBasis::Lower)
}

fn authenticity(file: &FileAnalysis) -> Table {
    let found = &file.detections;
    let checked = ran(file, "authenticity")
        && !file.is_dsd_header_only()
        && found.summary != "Not analyzed"
        && !found.is_digital_silence();
    let depth = if found.is_digital_silence() {
        format!("{MISSING} ({})", found.display_status())
    } else {
        bits(file, " of ")
    };
    let source = if found.transcoding {
        "Possible"
    } else if found.lossy {
        "Lossy format"
    } else if !checked || file.lattice_score.is_none() {
        "Not checked"
    } else {
        "Not found"
    };
    let upsampling = if found.upsampling {
        "Possible"
    } else if !checked || found.lossy {
        "Not checked"
    } else {
        "Not found"
    };
    // The estimate also covers Vorbis. The separate bandwidth hint only
    // applies to certain MP3/AAC profiles and cannot establish compatibility.
    let usable_frequency = |hz: f64| hz.is_finite() && hz > 0.0;
    let hint = file
        .lossy_bandwidth_hint
        .as_ref()
        .is_some_and(|hint| usable_frequency(hint.cutoff_hz));
    let measured_bandwidth = ran(file, "spectrum")
        && file.error.is_none()
        && !file.is_dsd_header_only()
        && !found.is_digital_silence()
        && (hint || file.cutoff_hz.is_some_and(usable_frequency));
    let narrow = measured_bandwidth && (hint || (found.lossy && lower_bitrate(file)));
    let bandwidth = if !measured_bandwidth {
        "Not checked"
    } else if narrow {
        "Narrow"
    } else if !found.lossy {
        "Lossless format"
    } else if file
        .bitrate_estimate
        .is_some_and(|estimate| estimate.basis == EstimateBasis::Consistent)
    {
        "Normal"
    } else {
        "Not checked"
    };
    let md5 = match &file.flac_md5 {
        Some(FlacMd5Status::Match) => "Matches",
        Some(FlacMd5Status::Mismatch) => "Mismatch",
        Some(FlacMd5Status::NoSignature) => "No signature",
        Some(FlacMd5Status::Error(_)) => "Could not be verified",
        Some(FlacMd5Status::Present) => "Not checked",
        None if is_flac_stream(&file.format, file.codec.as_deref()) => "Not checked",
        None => "Not a FLAC file",
    };
    let bad_md5 = matches!(
        file.flac_md5,
        Some(FlacMd5Status::Mismatch | FlacMd5Status::Error(_))
    );
    Table {
        title: "Authenticity",
        rows: vec![
            row(
                "AAC or MP3 source",
                found
                    .transcode_signatures
                    .filter(|_| found.transcoding && checked)
                    .map(|s| s.label())
                    .unwrap_or_else(|| source.to_owned()),
                found.transcoding,
            ),
            row(
                "Lattice score",
                measured(file.lattice_score.map(f64::from), 3, ""),
                found.transcoding,
            ),
            row("Upsampling", upsampling, found.upsampling),
            row("Effective bits", depth, found.upscaling),
            row(
                "Cutoff",
                measured(file.cutoff_hz.map(|hz| hz / 1e3), 1, "kHz"),
                found.upsampling || narrow,
            ),
            row(
                "Spectral rolloff (85%)",
                measured(file.spectral_rolloff_85_hz.map(|hz| hz / 1e3), 2, "kHz"),
                false,
            ),
            row("Bandwidth for bitrate", bandwidth, narrow),
            row("FLAC MD5", md5, bad_md5),
        ],
    }
}

fn loudness(file: &FileAnalysis) -> Table {
    let lufs = |value: Option<f32>| measured(value.map(f64::from), 1, "LUFS");
    let peaks = file.loudness_peaks.as_ref();
    let clipping = file.measured_clipping();
    let clipped = clipping.map_or_else(|| MISSING.into(), |c| c.clipped_samples.to_string());
    Table {
        title: "Loudness and level",
        rows: vec![
            row("Integrated", lufs(file.integrated_lufs), false),
            row(
                "Momentary max",
                lufs(peaks.and_then(|p| p.momentary).map(|p| p.lufs)),
                false,
            ),
            row(
                "Short-term max",
                lufs(peaks.and_then(|p| p.short_term).map(|p| p.lufs)),
                false,
            ),
            row(
                "Loudness range",
                measured(file.loudness_range_lu.map(f64::from), 1, "LU"),
                false,
            ),
            row(
                "Dynamics",
                measured(file.dr_db.map(f64::from), 1, "dB"),
                false,
            ),
            row(
                "Track RMS",
                measured(file.rms_dbfs.map(f64::from), 2, "dBFS"),
                false,
            ),
            row(
                "Crest factor",
                measured(file.crest_factor_db.map(f64::from), 2, "dB"),
                false,
            ),
            row(
                "True peak",
                measured(clipping.map(|c| f64::from(c.true_peak_dbtp)), 1, "dBTP"),
                false,
            ),
            row(
                "Clipped samples",
                clipped,
                clipping.is_some_and(|c| c.clipped),
            ),
        ],
    }
}

fn stereo(file: &FileAnalysis) -> Table {
    let balance = match file.stereo_balance {
        Some(StereoBalance::Measured {
            right_minus_left_db: difference,
        }) if difference.is_finite() => match number(f64::from(difference.abs()), 1).as_str() {
            "0.0" => "0.0 dB".into(),
            level if difference < 0.0 => format!("L +{level} dB"),
            level => format!("R +{level} dB"),
        },
        Some(StereoBalance::LeftSilent) => "Left is silent".into(),
        Some(StereoBalance::RightSilent) => "Right is silent".into(),
        _ => MISSING.into(),
    };
    let high = match &file.high_frequency_stereo {
        Some(high) if high.narrowed => "Narrowed",
        Some(_) => "Normal",
        None => MISSING,
    };
    let same = match file.fake_stereo {
        Some(true) => "Yes",
        Some(false) => "No",
        None => MISSING,
    };
    let events = |count: Option<u64>| count.map_or(MISSING.into(), |n| n.to_string());
    let discontinuities = file
        .discontinuities
        .as_ref()
        .filter(|_| file.error.is_none() && !file.is_dsd_header_only());
    let clicks = discontinuities
        .filter(|_| ran(file, "clicks"))
        .map(|d| d.clicks.count);
    let dropouts = discontinuities
        .filter(|_| ran(file, "dropouts"))
        .map(|d| d.dropouts.count);
    Table {
        title: "Stereo and defects",
        rows: vec![
            row(
                "Stereo correlation",
                measured(file.phase_correlation.map(f64::from), 2, ""),
                false,
            ),
            row("Channel balance", balance, false),
            row("High-frequency stereo", high, false),
            row("Same signal L and R", same, file.fake_stereo == Some(true)),
            row(
                "DC offset",
                measured(file.dc_offset.as_ref().map(|dc| dc.max_abs * 100.0), 3, "%"),
                false,
            ),
            row(
                "Possible clicks",
                events(clicks),
                clicks.is_some_and(|n| n > 0),
            ),
            row(
                "Possible dropouts",
                events(dropouts),
                dropouts.is_some_and(|n| n > 0),
            ),
        ],
    }
}

/// The four tables of a track page, left to right and top to bottom.
pub(super) fn tables(file: &FileAnalysis) -> [Table; 4] {
    [
        file_table(file),
        authenticity(file),
        loudness(file),
        stereo(file),
    ]
}

#[cfg(test)]
#[path = "../../tests/unit/pdf_report/facts.rs"]
mod tests;
