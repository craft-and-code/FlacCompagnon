//! Human-readable analysis measurements.

use crate::args::Args;
use flaccompagnon_core::{decode::FlacMd5Status, FileAnalysis};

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
        "{} events, {}, {}",
        clipping.clip_events,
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
        println!(
            "  Authenticity: {} — {}",
            file.detections.display_status(),
            file.detections.detail
        );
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
        println!("  Spectral cutoff: {:?} Hz", file.cutoff_hz);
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
        println!(
            "  Stereo: fake {:?}, balance {:?}",
            file.fake_stereo, file.stereo_balance
        );
    }
    if args.selected("phase") {
        println!(
            "  Phase: global {:?}, inverted {:?}, local {:?}",
            file.phase_correlation, file.phase_inverted, file.local_phase
        );
    }
    if args.selected("hf-stereo") {
        println!("  HF stereo: {:?}", file.high_frequency_stereo);
    }
    if args.selected("clipping") {
        println!("  Clipping: {}", clipping_text(file));
    }
    if args.selected("loudness") {
        println!(
            "  Loudness: integrated {:?} LUFS, peaks {:?}, range {:?} LU",
            file.integrated_lufs, file.loudness_peaks, file.loudness_range_lu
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
    if args.selected("clicks") {
        println!(
            "  Suspected clicks: {:?}",
            file.discontinuities.as_ref().map(|d| d.clicks.count)
        );
    }
    if args.selected("dropouts") {
        println!(
            "  Suspected dropouts: {:?}",
            file.discontinuities.as_ref().map(|d| d.dropouts.count)
        );
    }
    if args.selected("dc-offset") {
        println!("  DC offset: {:?}", file.dc_offset);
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
