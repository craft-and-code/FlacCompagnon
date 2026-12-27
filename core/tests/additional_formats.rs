//! Actual import, preview and applicable analysis over the shared native corpus.
use flaccompagnon_core::{
    analyze_file, analyze_file_selected, gather_targets, is_supported_audio, AnalysisSelection,
    FlacMd5Status, ScanOptions, Stage,
};
use std::path::{Path, PathBuf};
fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/native-extra")
        .join(name)
}
#[test]
fn imported_additional_formats_reach_preview_and_applicable_analysis() {
    for (name, rate, channels, frames, bits) in [
        ("track.wv", 44100, 2, 44100, Some(16)),
        ("float32.wv", 8000, 1, 80, None),
        ("hybrid-lossy.wv", 44100, 2, 512, None),
        ("tone-sv8.mpc", 44100, 2, 44113, None),
        ("ramp.ape", 44100, 2, 132300, Some(16)),
        ("silence-3970.ape", 44100, 2, 882000, Some(16)),
    ] {
        let path = fixture(name);
        let before = std::fs::read(&path).unwrap();
        let mut preview = flaccompagnon_core::decode::PcmStreamDecoder::open(&path).unwrap();
        let mut counted = 0;
        while let Some(pcm) = preview.next_chunk().unwrap() {
            counted += pcm.len() / channels;
        }
        assert_eq!(counted, frames);
        let result = analyze_file(&path, &ScanOptions::default());
        assert!(result.error.is_none(), "{name}: {:?}", result.error);
        assert_eq!(
            (result.sample_rate, result.channels, result.declared_bits),
            (rate, channels, bits)
        );
        assert!((result.duration_secs - frames as f64 / rate as f64).abs() < 1e-9);
        assert!(result.clipping.peak.is_finite());
        assert!(result.flac_md5.is_none() && result.badge.is_none());
        if name.starts_with("silence") {
            assert!(result.detections.is_digital_silence());
            assert!(result.cutoff_hz.is_none());
            assert!(result.cutoff_ratio.is_none());
            assert!(result.spectral_rolloff_85_hz.is_none());
            assert_eq!(result.real_bit_depth, None);
            assert!(!result.detections.upscaling);
        } else {
            assert!(result.cutoff_hz.is_some(), "{name}");
            assert!(result.spectral_rolloff_85_hz.is_some(), "{name}");
            assert_eq!(result.real_bit_depth, bits, "{name}");
            assert_eq!(result.bit_depth_evidence.is_some(), bits.is_some());
            assert_eq!(result.detections.summary == "Not analyzed", bits.is_none());
        }
        let coverage = result
            .analyses_run
            .as_ref()
            .expect("explicit applicable coverage");
        for available in [
            "spectrum",
            "stereo",
            "phase",
            "loudness",
            "clipping",
            "fingerprints",
        ] {
            assert!(coverage.iter().any(|s| s == available));
        }
        assert!(!coverage.iter().any(|s| s == "flac-md5"));
        for check in ["authenticity", "bit-depth"] {
            assert_eq!(
                coverage.iter().any(|s| s == check),
                bits.is_some(),
                "{name}"
            );
        }
        assert!(result.file_md5.is_some() && result.file_crc32.is_some());
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}
#[test]
fn folders_and_uppercase_musepack_aliases_keep_all_native_files() {
    let dir = tempfile::tempdir().unwrap();
    for (source, name) in [
        ("track.wv", "a.WV"),
        ("tone-sv8.mpc", "b.MPC"),
        ("tone-sv8.mpc", "c.MP+"),
        ("tone-sv8.mpc", "d.MPP"),
        ("ramp.ape", "f.APE"),
    ] {
        assert!(is_supported_audio(Path::new(name)), "not imported: {name}");
        std::fs::copy(fixture(source), dir.path().join(name)).unwrap();
    }
    std::fs::write(dir.path().join("cover.jpg"), b"not audio").unwrap();
    std::fs::copy(fixture("speex-nb.spx"), dir.path().join("e.SPX")).unwrap();
    assert!(!is_supported_audio(Path::new("e.SPX")));
    assert_eq!(
        gather_targets(&[dir.path().to_string_lossy().into_owned()], true).len(),
        5
    );
}

#[test]
fn source_labels_follow_content_including_tagged_ape() {
    let dir = tempfile::tempdir().unwrap();
    for (name, extension, expected) in [
        ("track.wv", "ape", "WavPack"),
        ("ramp.ape", "flac", "APE"),
        ("tone-sv8.mpc", "wav", "Musepack"),
    ] {
        let path = dir.path().join(format!("misnamed.{extension}"));
        std::fs::copy(fixture(name), &path).unwrap();
        let file = analyze_file(&path, &ScanOptions::default());
        assert!(file.error.is_none(), "{file:?}");
        assert_eq!(file.format, expected);
        assert!(file.ext_mismatch);
        assert!(file.flac_md5.is_none());
    }
    let path = dir.path().join("tagged.ape");
    let mut bytes = b"ID3\x04\0\0\0\0\0\0".to_vec();
    bytes.extend(std::fs::read(fixture("ramp.ape")).unwrap());
    std::fs::write(&path, &bytes).unwrap();
    let file = analyze_file(&path, &ScanOptions::default());
    assert!(file.error.is_none(), "{file:?}");
    assert_eq!(file.format, "APE");
    assert!(!file.ext_mismatch);
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
}
#[test]
fn late_crc_failures_and_invalid_musepack_never_publish_completed_measurements() {
    let dir = tempfile::tempdir().unwrap();
    let damaged = |name: &str, entry: usize| {
        let mut bytes = std::fs::read(fixture(name)).unwrap();
        let start = u32::from_le_bytes(bytes[entry..entry + 4].try_into().unwrap()) as usize;
        // The seek position can begin inside a word. Alter compressed data
        // beyond the boundary padding to force a real integrity failure.
        bytes[start + 16] ^= 0x7f;
        let path = dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    };
    for path in [
        damaged("ramp.ape", 80),
        damaged("alternating24.ape", 76),
        damaged("stereo32-wide.ape", 76),
        fixture("musepack-invalid-seek.mpc"),
    ] {
        let original = std::fs::read(&path).unwrap();
        let file = analyze_file(&path, &ScanOptions::default());
        assert!(file.error.is_some(), "{file:?}");
        assert!(file.cutoff_hz.is_none());
        assert!(file.integrated_lufs.is_none());
        assert!(file.real_bit_depth.is_none() && file.badge.is_none());
        assert_ne!(file.detections.summary, "Clean");
        assert_eq!(std::fs::read(&path).unwrap(), original);
    }
}
#[test]
fn cancelled_native_analysis_skips_fingerprints_and_completed_results() {
    for name in ["track.wv", "tone-sv8.mpc", "silence-3970.ape"] {
        let file = flaccompagnon_core::analyze_file_cancellable(
            &fixture(name),
            &ScanOptions::default(),
            &|| true,
        );
        assert!(file.error.as_deref().unwrap().contains("cancelled"));
        assert!(file.file_md5.is_none() && file.file_crc32.is_none());
        assert!(file.cutoff_hz.is_none() && file.badge.is_none());
    }
}
#[test]
fn unavailable_only_requests_do_not_claim_unrequested_signal_measurements() {
    let selection = flaccompagnon_core::AnalysisSelection::from_names([
        "authenticity",
        "bit-depth",
        "flac-md5",
    ])
    .unwrap();
    let file = flaccompagnon_core::analyze_file_selected(
        &fixture("hybrid-lossy.wv"),
        &ScanOptions::default(),
        selection,
    );
    assert!(file.error.is_none());
    assert_eq!(file.declared_bits, None);
    assert_eq!(file.analyses_run, Some(vec![]));
    assert!(file.cutoff_hz.is_none() && file.clipping.peak == 0.0 && file.file_md5.is_none());
    assert!(file.detections.detail.contains("unavailable"));
}

#[test]
fn lossless_native_depth_matches_flac_including_a_final_low_bit_above_f32_precision() {
    for (name, declared, effective) in [
        ("alternating24", 24, 24),
        ("padded24", 24, 16),
        ("last32", 32, 32),
        ("stereo32-wide", 32, 32),
    ] {
        let analyze =
            |ext| analyze_file(&fixture(&format!("{name}.{ext}")), &ScanOptions::default());
        let reference = analyze("flac");
        assert_eq!(reference.error, None);
        assert_eq!(reference.flac_md5, Some(FlacMd5Status::Match));
        assert_eq!(reference.real_bit_depth, Some(effective));
        for ext in ["ape", "wv"] {
            let file = analyze(ext);
            assert_eq!(file.error, None, "{name}.{ext}");
            assert_eq!(file.declared_bits, Some(declared));
            assert_eq!(file.real_bit_depth, Some(effective));
            assert_eq!(file.samples_per_channel, reference.samples_per_channel);
            assert_eq!(file.bit_depth_evidence, reference.bit_depth_evidence);
            assert_eq!(file.detections.upscaling, effective < declared);
            assert_eq!(file.detections.detail, reference.detections.detail);
            assert_eq!(file.badge, reference.badge);
            assert_eq!(file.flac_md5, None);
        }
    }
}

#[test]
fn native_authenticity_and_depth_can_be_requested_independently() {
    for name in ["padded24.ape", "padded24.wv"] {
        for check in ["authenticity", "bit-depth"] {
            let selection = AnalysisSelection::from_names([check]).unwrap();
            let file = analyze_file_selected(&fixture(name), &ScanOptions::default(), selection);
            assert_eq!(file.error, None);
            assert_eq!(file.analyses_run, Some(selection.names()));
            assert_eq!(file.detections.upscaling, check == "authenticity");
            assert_eq!(file.real_bit_depth, (check == "bit-depth").then_some(16));
            assert_eq!(file.cutoff_hz, None);
            assert_eq!(file.file_md5, None);
        }
    }
}

#[test]
fn cancellation_at_the_codec_search_cannot_publish_a_clean_native_result() {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    };
    for name in ["track.wv", "ramp.ape"] {
        let stopped = Arc::new(AtomicBool::new(false));
        let hook = stopped.clone();
        let file = flaccompagnon_core::with_stage_hook(
            move |stage| hook.store(stage == Stage::TranscodingSearch, Ordering::Relaxed),
            || {
                flaccompagnon_core::analyze_file_cancellable(
                    &fixture(name),
                    &ScanOptions::default(),
                    &|| stopped.load(Ordering::Relaxed),
                )
            },
        );
        assert!(file
            .error
            .as_deref()
            .is_some_and(|e| e.contains("cancelled")));
        assert!(file.real_bit_depth.is_none() && file.lattice_score.is_none());
        assert_eq!(file.detections.summary, "Not analyzed");
    }
}
