//! Human-readable analysis measurements.

use crate::args::Args;
use flaccompagnon_core::{
    analysis::{local_phase::PhaseSummary, loudness_peaks::LoudnessPeak, stereo::StereoBalance},
    decode::FlacMd5Status,
    FileAnalysis,
};
use std::path::Path;

pub(crate) fn heading(path: &Path, args: &Args, total: usize) {
    // Keep a single -a result compact while making redirected batches self-contained.
    if args.show_results || total > 1 {
        println!("{}", path.display());
    }
}

fn reading<T>(value: Option<T>, format: impl FnOnce(T) -> String) -> String {
    value.map(format).unwrap_or_else(|| "—".into())
}

fn yes_no(value: Option<bool>) -> &'static str {
    match value {
        Some(true) => "yes",
        Some(false) => "no",
        None => "—",
    }
}

fn peak_text(peak: Option<LoudnessPeak>) -> String {
    reading(peak, |p| {
        format!("{:.2} LUFS at {:.3} s", p.lufs, p.start_secs)
    })
}

fn phase_text(phase: Option<PhaseSummary>) -> String {
    reading(phase, |p| {
        format!(
            "{:.4}, minimum {:.4} at {:.3} s, {:.1}% opposed ({} eligible windows)",
            p.correlation,
            p.minimum_correlation,
            p.minimum_start_secs,
            p.opposed_fraction * 100.0,
            p.eligible_windows,
        )
    })
}

fn display_phase(file: &FileAnalysis) {
    println!(
        "  Phase: global correlation {}, inverted {}",
        reading(file.phase_correlation, |r| format!("{r:.4}")),
        yes_no(file.phase_inverted),
    );
    if let Some(local) = &file.local_phase {
        println!(
            "    Local: {} windows of {:.1} ms, {:.1} ms hop",
            local.analyzed_windows,
            local.window_secs * 1000.0,
            local.hop_secs * 1000.0,
        );
        println!("    Broadband: {}", phase_text(local.broadband));
        for band in &local.bands {
            if band.high_hz > band.low_hz {
                println!(
                    "    {}–{} Hz: {}",
                    band.low_hz,
                    band.high_hz,
                    phase_text(band.summary)
                );
            }
        }
    } else {
        println!("    Local: —");
    }
}

pub(crate) fn flac_md5_label(status: Option<&FlacMd5Status>) -> String {
    let Some(status) = status else {
        return "N/A".to_string();
    };
    let label = status.label();
    // The column already identifies MD5; reuse the core wording without its prefix.
    label.strip_prefix("MD5 ").unwrap_or(&label).to_string()
}

fn clipping_text(file: &FileAnalysis) -> String {
    let Some(clipping) = file.measured_clipping() else {
        return "unavailable".into();
    };
    let level = |peak: f32, unit: &str| {
        if peak.is_finite() {
            format!("{peak:.2} {unit}")
        } else {
            "—".into()
        }
    };
    format!(
        "{} event{}, {}, {}",
        clipping.clip_events,
        if clipping.clip_events == 1 { "" } else { "s" },
        level(clipping.peak_dbfs, "dBFS"),
        level(clipping.true_peak_dbtp, "dBTP")
    )
}

pub(crate) fn display(file: &FileAnalysis, args: &Args) {
    if let Some(error) = &file.error {
        println!("  Error: {error}");
        return;
    }
    if args.selected("authenticity") {
        let status = file.detections.display_status();
        let detail = file.detections.detail.trim();
        if detail.is_empty() || detail == status {
            println!("  Authenticity: {status}");
        } else if detail.starts_with(&format!("{status} — ")) {
            println!("  Authenticity: {detail}");
        } else {
            println!("  Authenticity: {status} — {detail}");
        }
    }
    if args.selected("bit-depth") {
        println!(
            "  Bit depth: declared {}, effective {}",
            file.declared_bits
                .map_or_else(|| "—".into(), |bits| bits.to_string()),
            file.effective_depth_label().as_deref().unwrap_or("—")
        );
    }
    if args.selected("spectrum") {
        println!(
            "  Spectral cutoff: {}",
            reading(file.cutoff_hz, |hz| format!("{hz:.0} Hz"))
        );
        if let Some(hint) = file.lossy_bandwidth_hint.as_ref() {
            println!(
                "  Bandwidth hint: {} kbps audio, effective cutoff around {:.1} kHz. Source material and encoder settings can affect the cutoff.",
                hint.audio_bitrate_kbps,
                hint.cutoff_hz / 1000.0
            );
        }
        if let Some(text) = bitrate_text(file) {
            println!("  Bitrate: {text}");
        }
    }
    if args.selected("stereo") {
        let balance = reading(file.stereo_balance, |value| match value {
            StereoBalance::Measured {
                right_minus_left_db,
            } => format!("R − L {right_minus_left_db:+.2} dB"),
            StereoBalance::LeftSilent => "left silent".into(),
            StereoBalance::RightSilent => "right silent".into(),
        });
        println!(
            "  Stereo: nearly identical channels = {}, balance {balance}",
            yes_no(file.fake_stereo)
        );
    }
    if args.selected("phase") {
        display_phase(file);
    }
    if args.selected("hf-stereo") {
        let width = reading(file.high_frequency_stereo, |hf| {
            format!(
                "Side/Mid {:.2} dB, reference {:.2} dB, narrowed {} ({:.1}% of blocks)",
                hf.side_to_mid_db,
                hf.reference_side_to_mid_db,
                yes_no(Some(hf.narrowed)),
                hf.narrowed_block_fraction * 100.0,
            )
        });
        println!("  HF stereo: {width}");
    }
    if args.selected("clipping") {
        println!("  Clipping: {}", clipping_text(file));
    }
    if args.selected("loudness") {
        println!(
            "  Loudness: integrated {}, range {}, momentary max {}, short-term max {}",
            reading(file.integrated_lufs, |v| format!("{v:.2} LUFS")),
            reading(file.loudness_range_lu, |v| format!("{v:.2} LU")),
            peak_text(file.loudness_peaks.and_then(|p| p.momentary)),
            peak_text(file.loudness_peaks.and_then(|p| p.short_term)),
        );
    }
    if args.selected("dynamics") {
        for (label, value, unit) in [
            ("Dynamic range", file.dr_db, "dB"),
            ("Track RMS", file.rms_dbfs, "dBFS"),
            ("Crest factor", file.crest_factor_db, "dB"),
        ] {
            match value {
                Some(db) => println!("  {label}: {db:.2} {unit}"),
                None => println!("  {label}: —"),
            }
        }
    }
    if args.selected("noise-floor") {
        match file.noise_floor {
            Some(noise) => match noise.estimate_dbfs {
                Some(level) => println!(
                    "  Noise floor estimate: {level:.2} dBFS ({} eligible windows)",
                    noise.eligible_windows
                ),
                None => println!(
                    "  Noise floor estimate: unavailable ({} eligible windows)",
                    noise.eligible_windows
                ),
            },
            None => println!("  Noise floor estimate: unavailable"),
        }
    }
    let events = file.discontinuities.as_ref();
    for (name, count) in [
        ("clicks", events.map(|d| d.clicks.count)),
        ("dropouts", events.map(|d| d.dropouts.count)),
    ] {
        if args.selected(name) {
            println!("  Suspected {name}: {}", reading(count, |n| n.to_string()));
        }
    }
    if args.selected("dc-offset") {
        let offset = reading(file.dc_offset.as_ref(), |dc| {
            let means = dc
                .channel_means
                .iter()
                .enumerate()
                .map(|(i, mean)| format!("Ch {} {:+.5}%", i + 1, mean * 100.0))
                .collect::<Vec<_>>()
                .join(", ");
            format!("max {:.5}% of full scale ({means})", dc.max_abs * 100.0)
        });
        println!("  DC offset: {offset}");
    }
    if args.selected("flac-md5") {
        println!("  FLAC MD5: {}", flac_md5_label(file.flac_md5.as_ref()));
    }
    if args.selected("fingerprints") {
        println!(
            "  File MD5: {}; CRC32: {}",
            file.file_md5.as_deref().unwrap_or("N/A"),
            file.file_crc32.as_deref().unwrap_or("N/A")
        );
    }
}

/// "320 kbps, estimated 128 kbps (lower: …)": the file's own bitrate next to
/// the one its audio is worth.
fn bitrate_text(file: &FileAnalysis) -> Option<String> {
    use flaccompagnon_core::analysis::bitrate_estimate::EstimateBasis as Basis;
    let bitrate = file.bitrate_kbps?;
    let Some(estimate) = file.bitrate_estimate else {
        return Some(format!("{bitrate} kbps"));
    };
    let basis = match estimate.basis {
        Basis::Consistent => "nothing suggests a lower one",
        Basis::Lower => "lower than the file claims",
        Basis::LowerUnconfirmed => "sharp treble cut, no codec trace to confirm it",
        Basis::Untested => "not tested",
    };
    Some(format!(
        "{bitrate} kbps, estimated {} kbps ({basis})",
        estimate.kbps
    ))
}

#[cfg(test)]
#[path = "../tests/unit/display.rs"]
mod tests;
