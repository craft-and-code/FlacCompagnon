//! Native DSD entry points must work with no external decoder configured.
use flaccompagnon_core::{
    analyze_file,
    spectrogram::{self, AnalysisOptions},
    ScanOptions,
};
use std::path::Path;
fn fixture(ext: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("tests/fixtures/native-dsd/tone.{ext}"))
}
#[test]
fn dsd_analysis_and_spectrogram_need_no_external_program() {
    for (name, source_rate, channels) in [
        ("tone.dsf", 2_822_400, 1),
        ("tone.dff", 2_822_400, 1),
        ("stereo128.dsf", 5_644_800, 2),
        ("stereo128.dff", 5_644_800, 2),
    ] {
        let path = fixture("dsf").with_file_name(name);
        let before = std::fs::read(&path).unwrap();
        let result = analyze_file(&path, &ScanOptions::default());
        assert!(result.error.is_none(), "{:?}", result.error);
        assert_eq!(result.sample_rate, source_rate);
        assert_eq!(result.channels, channels);
        assert!((result.duration_secs - 65_536.0 / f64::from(source_rate)).abs() < 1e-12);
        assert!(result.dc_offset.is_some());
        assert!(!spectrogram::requires_dsd_decoder(&path));
        let options = AnalysisOptions {
            width: 80,
            height: 257,
            fft_size: Some(512),
            ..Default::default()
        };
        let (data, info) = spectrogram::analyze_file(&path, &options, None, &|| false).unwrap();
        assert_eq!(data.signal().frames, 8192);
        assert_eq!(info.sample_rate, source_rate / 8);
        assert_eq!(info.channels, channels);
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}
#[test]
fn cancelled_dsd_visitation_never_calls_the_sink() {
    let mut published = false;
    let result = flaccompagnon_core::decode::dsd_native::visit(
        &fixture("dsf"),
        1,
        352_800,
        &mut |_| {
            published = true;
            Ok(())
        },
        &|| true,
    );
    assert!(result.is_err());
    assert!(!published);
}

#[test]
fn public_dsd_entry_point_ignores_an_absent_external_program_for_native_profile() {
    let result = flaccompagnon_core::decode::decode_and_analyze_dsd(
        "/no-external-decoder",
        &fixture("dsf"),
        1,
        352_800,
    )
    .unwrap();
    assert_eq!(result.sample_rate, 352_800);
    assert_eq!(result.channels, 1);
}

#[test]
fn pcm_with_the_expected_rate_cannot_be_published_as_dsd() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ordinary.dsf");
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 352_800,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut writer = hound::WavWriter::create(&path, spec).unwrap();
    for _ in 0..4096 {
        writer.write_sample(0.25f32).unwrap();
    }
    writer.finalize().unwrap();
    let mut published = false;
    let result = flaccompagnon_core::decode::dsd_native::visit(
        &path,
        1,
        352_800,
        &mut |_| {
            published = true;
            Ok(())
        },
        &|| false,
    );
    assert!(result.is_err(), "PCM was accepted as DSD");
    assert!(!published);
}

#[test]
fn spectrogram_decoding_uses_the_dsd_signature_even_with_a_flac_extension() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("misnamed.flac");
    std::fs::copy(fixture("dsf"), &path).unwrap();
    let options = AnalysisOptions {
        width: 80,
        height: 257,
        fft_size: Some(512),
        ..Default::default()
    };
    let (data, info) = spectrogram::analyze_file(&path, &options, None, &|| false).unwrap();
    assert_eq!(info.sample_rate, 352_800);
    assert_eq!(data.signal().frames, 8192);
    assert!(info.format.contains("DSD64"));
}

#[test]
fn cancelling_after_a_native_chunk_does_not_publish_a_second_chunk_or_success() {
    use std::cell::Cell;
    let cancelled = Cell::new(false);
    let mut chunks = 0;
    let result = flaccompagnon_core::decode::dsd_native::visit(
        &fixture("dsf").with_file_name("stereo128.dsf"),
        2,
        705_600,
        &mut |samples| {
            assert_eq!(samples.len(), 2048 * 2);
            chunks += 1;
            cancelled.set(true);
            Ok(())
        },
        &|| cancelled.get(),
    );
    assert!(result.is_err());
    assert_eq!(chunks, 1);
}

#[test]
fn changed_dsd_rate_or_channel_hints_fail_before_sink_publication() {
    for (channels, rate) in [(2, 352_800), (1, 705_600), (0, 352_800)] {
        let mut published = false;
        let result = flaccompagnon_core::decode::dsd_native::visit(
            &fixture("dsf"),
            channels,
            rate,
            &mut |_| {
                published = true;
                Ok(())
            },
            &|| false,
        );
        assert!(result.is_err());
        assert!(!published);
    }
}

#[test]
fn full_dsd_analysis_observes_an_already_cancelled_request() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let checks = AtomicUsize::new(0);
    let result = flaccompagnon_core::analyze_file_cancellable(
        &fixture("dsf"),
        &ScanOptions::default(),
        &|| {
            checks.fetch_add(1, Ordering::Relaxed);
            true
        },
    );
    assert!(
        result
            .error
            .as_deref()
            .is_some_and(|e| e.contains("cancelled")),
        "ignored cancellation: {:?}, checks={}",
        result.error,
        checks.load(Ordering::Relaxed)
    );
    assert!(result.badge.is_none());
    assert!(result.dc_offset.is_none());
}

#[test]
fn full_dsd_analysis_observes_cancellation_during_native_filtering() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let checks = AtomicUsize::new(0);
    let result = flaccompagnon_core::analyze_file_cancellable(
        &fixture("dsf").with_file_name("stereo128.dsf"),
        &ScanOptions::default(),
        &|| checks.fetch_add(1, Ordering::Relaxed) >= 25,
    );
    assert!(
        result
            .error
            .as_deref()
            .is_some_and(|e| e.contains("cancelled")),
        "ignored cancellation: {:?}, checks={}",
        result.error,
        checks.load(Ordering::Relaxed)
    );
    assert!(result.badge.is_none());
    assert!(result.dc_offset.is_none());
}

#[test]
fn full_analysis_selects_the_dsd_decoder_by_signature_for_misnamed_sources() {
    let directory = tempfile::tempdir().unwrap();
    for (source, rate, channels) in [("tone.dsf", 2_822_400, 1), ("stereo128.dff", 5_644_800, 2)] {
        for name in ["misnamed.flac", "misnamed.wav", "no-extension"] {
            let path = directory.path().join(name);
            std::fs::copy(fixture("dsf").with_file_name(source), &path).unwrap();
            let result = analyze_file(&path, &ScanOptions::default());
            assert!(
                result.error.is_none(),
                "{source} as {name}: {:?}",
                result.error
            );
            assert_eq!(result.sample_rate, rate);
            assert_eq!(result.channels, channels);
            assert!((result.duration_secs - 65_536.0 / f64::from(rate)).abs() < 1e-12);
            assert!(result.format.starts_with("DSD"));
            assert_eq!(result.ext_mismatch, name != "no-extension");
            assert!(result.flac_md5.is_none());
        }
    }
}

#[test]
fn cancelled_legacy_dsd_visit_does_not_try_to_start_an_external_program() {
    for cancel_after in [0, 1] {
        let checks = std::cell::Cell::new(0);
        let mut published = false;
        let result = flaccompagnon_core::decode::dsd::visit_dsd_pcm(
            "missing-external-decoder",
            &fixture("dsf"),
            1,
            352_800,
            &mut |_| {
                published = true;
                Ok(())
            },
            &|| {
                let at = checks.get();
                checks.set(at + 1);
                at >= cancel_after
            },
        );
        assert!(result.err().unwrap().to_string().contains("cancelled"));
        assert!(!published);
    }
}

#[test]
fn pcm_named_dsf_stays_pcm_and_reports_the_extension_mismatch() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("ordinary.dsf");
    let mut writer = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )
    .unwrap();
    for _ in 0..4096 {
        writer.write_sample(0.125f32).unwrap();
    }
    writer.finalize().unwrap();
    let result = flaccompagnon_core::analyze_file_selected(
        &path,
        &ScanOptions::default(),
        flaccompagnon_core::AnalysisSelection::from_names(["dc-offset"]).unwrap(),
    );
    assert!(result.error.is_none(), "{:?}", result.error);
    assert_eq!(result.sample_rate, 48_000);
    assert_eq!(result.channels, 1);
    assert!(!result.format.starts_with("DSD"));
    assert!(result.ext_mismatch);
    assert!(result.badge.is_none());
    assert_eq!(result.dc_offset.unwrap().channel_means, vec![0.125]);
}

#[test]
fn dsf_duration_uses_valid_source_bits_instead_of_rounded_pcm_frames() {
    let directory = tempfile::tempdir().unwrap();
    for (name, rate, channels) in [("tone.dsf", 2_822_400, 1), ("stereo128.dsf", 5_644_800, 2)] {
        let mut bytes = std::fs::read(fixture("dsf").with_file_name(name)).unwrap();
        bytes[64..72].copy_from_slice(&65_535u64.to_le_bytes());
        let path = directory.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        let result = analyze_file(&path, &ScanOptions::default());
        assert!(result.error.is_none(), "{:?}", result.error);
        assert_eq!(result.channels, channels);
        assert_eq!(result.duration_secs, 65_535.0 / f64::from(rate));
    }
}

#[test]
fn md5_only_does_not_treat_a_misnamed_dsd_source_as_flac() {
    let directory = tempfile::tempdir().unwrap();
    for source in ["tone.dsf", "stereo128.dff"] {
        let path = directory.path().join("misnamed.flac");
        std::fs::copy(fixture("dsf").with_file_name(source), &path).unwrap();
        let result = flaccompagnon_core::analyze_file_selected(
            &path,
            &ScanOptions::default(),
            flaccompagnon_core::AnalysisSelection::from_names(["flac-md5"]).unwrap(),
        );
        assert!(result.error.is_none(), "{source}: {:?}", result.error);
        assert!(result.flac_md5.is_none(), "{source}: {:?}", result.flac_md5);
        assert!(result.ext_mismatch);
        assert!(result.dc_offset.is_none());
    }
}

#[test]
fn public_dsd_rejects_changed_hints_before_selecting_a_legacy_decoder() {
    for (name, channels, rate) in [
        ("tone.dsf", 8, 352_800),
        ("tone.dsf", 1, 176_400),
        ("tone.dsf", 1, u32::MAX),
        ("stereo128.dff", 1, 705_600),
    ] {
        let result = flaccompagnon_core::decode::decode_and_analyze_dsd(
            "missing-external-decoder",
            &fixture("dsf").with_file_name(name),
            channels,
            rate,
        );
        let error = result
            .err()
            .expect("source properties must match")
            .to_string();
        assert!(error.contains("DSD properties"), "{name}: {error}");
        let legacy = flaccompagnon_core::decode::dsd::visit_dsd_pcm(
            "missing-external-decoder",
            &fixture("dsf").with_file_name(name),
            channels,
            rate,
            &mut |_| panic!("changed DSD properties must not reach the sink"),
            &|| false,
        );
        let error = legacy
            .expect_err("legacy hints must also match")
            .to_string();
        assert!(error.contains("DSD properties"), "{name}: {error}");
    }
}

#[test]
fn ordinary_pcm_cannot_be_relabelled_dsd_through_the_legacy_decoder() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("ordinary.wav");
    let mut writer = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 1,
            sample_rate: 48_000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )
    .unwrap();
    for _ in 0..4096 {
        writer.write_sample(0.125f32).unwrap();
    }
    writer.finalize().unwrap();
    let result = flaccompagnon_core::decode::decode_and_analyze_dsd(
        "missing-external-decoder",
        &path,
        1,
        48_000,
    );
    let error = result.err().expect("only DSD is admitted").to_string();
    assert!(error.contains("not a DSF/DFF"), "{error}");
}

// These compatibility cases require FFmpeg; native DSD and output-header unit
// cases above/beside this integration suite have no executable dependency.
fn external_decoder_available() -> bool {
    std::process::Command::new("ffmpeg")
        .arg("-version")
        .output()
        .is_ok_and(|output| output.status.success())
}

#[test]
fn changed_external_dsd_output_is_refused_before_sink_publication() {
    use std::cell::Cell;
    if !external_decoder_available() {
        return;
    }
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("changing.dsf");
    let mut original = std::fs::read(fixture("dsf")).unwrap();
    original[56..60].copy_from_slice(&11_289_600u32.to_le_bytes());
    std::fs::write(&path, original).unwrap();
    let replacement = std::fs::read(fixture("dsf").with_file_name("stereo128.dsf")).unwrap();
    let checks = Cell::new(0);
    let mut published = 0;
    let result = flaccompagnon_core::decode::dsd::visit_dsd_pcm(
        "ffmpeg",
        &path,
        1,
        1_411_200,
        &mut |_| {
            published += 1;
            Ok(())
        },
        &|| {
            let check = checks.get();
            checks.set(check + 1);
            if check == 1 {
                std::fs::write(&path, &replacement).unwrap();
            }
            false
        },
    );
    assert!(
        result.is_err(),
        "accepted changed output: {result:?}, published={published}"
    );
    assert_eq!(published, 0);
}

#[cfg(unix)]
#[test]
fn a_protocol_looking_relative_dsd_name_reads_the_selected_file() {
    if !external_decoder_available() {
        return;
    }
    const CHILD: &str = "FLACCOMPAGNON_DSD_PROTOCOL_FIXTURE_CHILD";
    if std::env::var_os(CHILD).is_some() {
        let result = flaccompagnon_core::decode::decode_and_analyze_dsd(
            "ffmpeg",
            Path::new("file:source.dsf"),
            1,
            1_411_200,
        )
        .unwrap();
        assert_eq!(result.channels, 1);
        assert_eq!(result.sample_rate, 1_411_200);
        assert_eq!(result.duration_secs, 65_536.0 / 11_289_600.0);
        return;
    }
    let directory = tempfile::tempdir().unwrap();
    let mut selected = std::fs::read(fixture("dsf")).unwrap();
    selected[56..60].copy_from_slice(&11_289_600u32.to_le_bytes());
    std::fs::write(directory.path().join("file:source.dsf"), selected).unwrap();
    std::fs::copy(
        fixture("dsf").with_file_name("stereo128.dsf"),
        directory.path().join("source.dsf"),
    )
    .unwrap();
    let output = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "a_protocol_looking_relative_dsd_name_reads_the_selected_file",
            "--nocapture",
        ])
        .env(CHILD, "1")
        .current_dir(directory.path())
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn truncated_legacy_dsf_does_not_produce_a_complete_analysis() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("truncated256.dsf");
    let mut bytes = std::fs::read(fixture("dsf")).unwrap();
    bytes[56..60].copy_from_slice(&11_289_600u32.to_le_bytes());
    bytes.truncate(92 + 4096);
    std::fs::write(&path, bytes).unwrap();
    let options = ScanOptions {
        ffmpeg: Some("missing-external-decoder".into()),
        ..Default::default()
    };
    let result = analyze_file(&path, &options);
    assert!(
        result.error.is_some(),
        "truncated input accepted: duration={} badge={:?}",
        result.duration_secs,
        result.badge
    );
    assert!(result.error.as_deref().unwrap().contains("DSF"));
    assert!(result.badge.is_none());
}

#[test]
fn legacy_dsf_cannot_claim_more_source_samples_than_its_payload() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("declared256.dsf");
    let mut bytes = std::fs::read(fixture("dsf")).unwrap();
    bytes[56..60].copy_from_slice(&11_289_600u32.to_le_bytes());
    bytes[64..72].copy_from_slice(&6_553_600u64.to_le_bytes());
    std::fs::write(&path, bytes).unwrap();
    let options = ScanOptions {
        ffmpeg: Some("missing-external-decoder".into()),
        ..Default::default()
    };
    let result = analyze_file(&path, &options);
    assert!(
        result.error.is_some(),
        "impossible duration accepted: duration={} badge={:?}",
        result.duration_secs,
        result.badge
    );
    assert!(result.error.as_deref().unwrap().contains("DSF"));
    assert!(result.badge.is_none());
}

#[test]
fn legacy_dff_audio_extent_cannot_exceed_its_form() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("invalid256.dff");
    let mut bytes = std::fs::read(fixture("dsf").with_file_name("stereo128.dff")).unwrap();
    let fs = bytes.windows(4).position(|x| x == b"FS  ").unwrap();
    bytes[fs + 12..fs + 16].copy_from_slice(&11_289_600u32.to_be_bytes());
    let mut pos = 16;
    while pos < bytes.len() {
        let size = u64::from_be_bytes(bytes[pos + 4..pos + 12].try_into().unwrap());
        if &bytes[pos..pos + 4] == b"DSD " {
            bytes[pos + 4..pos + 12].copy_from_slice(&(size + 8192).to_be_bytes());
            break;
        }
        pos += 12 + size as usize + (size as usize & 1);
    }
    std::fs::write(&path, bytes).unwrap();
    let options = ScanOptions {
        ffmpeg: Some("missing-external-decoder".into()),
        ..Default::default()
    };
    let result = analyze_file(&path, &options);
    assert!(
        result.error.is_some(),
        "invalid DFF accepted: duration={} badge={:?}",
        result.duration_secs,
        result.badge
    );
    assert!(result.error.as_deref().unwrap().contains("DFF"));
    assert!(result.badge.is_none());
}

#[test]
fn valid_higher_rate_containers_keep_the_external_compatibility_path() {
    if !external_decoder_available() {
        return;
    }
    let directory = tempfile::tempdir().unwrap();
    for (source, channels) in [("tone.dsf", 1usize), ("stereo128.dff", 2)] {
        let path = directory.path().join(source);
        let mut bytes = std::fs::read(fixture("dsf").with_file_name(source)).unwrap();
        if source.ends_with("dsf") {
            bytes[56..60].copy_from_slice(&11_289_600u32.to_le_bytes());
        } else {
            let fs = bytes.windows(4).position(|x| x == b"FS  ").unwrap();
            bytes[fs + 12..fs + 16].copy_from_slice(&11_289_600u32.to_be_bytes());
        }
        std::fs::write(&path, bytes).unwrap();
        let mut received = 0;
        let frames = flaccompagnon_core::decode::dsd::visit_dsd_pcm(
            "ffmpeg",
            &path,
            channels,
            1_411_200,
            &mut |frame| {
                assert_eq!(frame.len(), channels);
                assert!(frame.iter().all(|sample| sample.is_finite()));
                received += 1;
                Ok(())
            },
            &|| false,
        )
        .unwrap();
        assert_eq!(frames, 8192, "{source}");
        assert_eq!(frames, received);
    }
}

#[test]
fn legacy_dsf_partial_last_byte_cannot_silently_lose_a_pcm_frame() {
    if !external_decoder_available() {
        return;
    }
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("partial-other-clock.dsf");
    let mut bytes = std::fs::read(fixture("dsf")).unwrap();
    // The 48-kHz clock family remains outside the native 44.1-kHz profile.
    bytes[56..60].copy_from_slice(&3_072_000u32.to_le_bytes());
    bytes[64..72].copy_from_slice(&65_535u64.to_le_bytes());
    // The last source byte holds seven valid LSB-first samples and one pad bit.
    *bytes.last_mut().unwrap() &= 0x7f;
    std::fs::write(&path, bytes).unwrap();
    assert_eq!(
        flaccompagnon_core::dsd::parse(&path).unwrap().sample_count,
        Some(65_535)
    );
    let decoded = flaccompagnon_core::decode::dsd::visit_dsd_pcm(
        "ffmpeg",
        &path,
        1,
        384_000,
        &mut |_| Ok(()),
        &|| false,
    );
    let result = analyze_file(
        &path,
        &ScanOptions {
            ffmpeg: Some("ffmpeg".into()),
            ..Default::default()
        },
    );
    match decoded {
        Ok(frames) => {
            // A future FFmpeg may preserve this final partial byte correctly.
            assert_eq!(frames, 8192, "a short decode reported success");
            assert!(result.error.is_none(), "{:?}", result.error);
        }
        Err(error) => {
            assert!(error.to_string().contains("incomplete DSD audio"));
            assert!(result.error.is_some());
            assert!(result.badge.is_none());
        }
    }
}

#[test]
fn legacy_dff_cannot_bypass_format_version_validation() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("version256.dff");
    let mut bytes = std::fs::read(fixture("dsf").with_file_name("stereo128.dff")).unwrap();
    let fs = bytes.windows(4).position(|x| x == b"FS  ").unwrap();
    bytes[fs + 12..fs + 16].copy_from_slice(&11_289_600u32.to_be_bytes());
    let mut unsupported = bytes.clone();
    unsupported[28] = 2;
    let mut reserved = bytes.clone();
    reserved[31] = 1;
    let mut duplicate = bytes.clone();
    duplicate.extend_from_within(16..32);
    let size = (duplicate.len() - 12) as u64;
    duplicate[4..12].copy_from_slice(&size.to_be_bytes());
    let mut late = bytes.clone();
    let version: Vec<_> = late.drain(16..32).collect();
    late.extend(version);
    let mut late_properties = bytes.clone();
    let size = u64::from_be_bytes(bytes[36..44].try_into().unwrap()) as usize;
    let properties: Vec<_> = late_properties.drain(32..44 + size + (size & 1)).collect();
    late_properties.extend(properties);
    for source in [unsupported, reserved, duplicate, late, late_properties] {
        std::fs::write(&path, source).unwrap();
        if external_decoder_available() {
            let analysis = analyze_file(
                &path,
                &ScanOptions {
                    ffmpeg: Some("ffmpeg".into()),
                    ..Default::default()
                },
            );
            assert!(
                analysis.error.is_some(),
                "unsupported DFF received {:?}",
                analysis.badge
            );
            assert!(analysis.badge.is_none());
        }
        assert!(
            flaccompagnon_core::dsd::parse(&path).is_err(),
            "invalid version was admitted"
        );
    }
}
