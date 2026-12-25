use super::*;
fn fixture(name: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/native-extra")
        .join(name)
}

#[test]
fn native_integer_codes_are_exact_or_rejected() {
    let scale = 2.0_f64.powi(31);
    for code in [i32::MIN, -16_777_217, -1, 0, 1, 16_777_217, i32::MAX] {
        assert_eq!(
            integer_sample(f64::from(code) / scale, scale).unwrap(),
            code
        );
    }
    for sample in [-1.1, 0.5 / scale, 1.0, f64::NAN] {
        assert!(integer_sample(sample, scale).is_err());
    }
}

#[test]
fn loud_ape24_prediction_preserves_every_sample_in_debug_builds() {
    let path = fixture("alternating24.ape");
    let mut samples = Vec::new();
    crate::decode::visit_pcm(
        &path,
        &mut |block| {
            samples.extend_from_slice(block);
            Ok(())
        },
        &|| false,
    )
    .unwrap();
    assert_eq!(samples.len(), 2048);
    for (i, sample) in samples.iter().enumerate() {
        let expected = if i % 2 == 0 { 7_800_001 } else { -7_800_001 };
        assert_eq!(*sample, expected as f32 / 8_388_608.0);
    }
}

#[test]
fn wavpack_storage_padding_is_not_upscaling_or_extra_gain() {
    let path = fixture("valid24.wv");
    let file = crate::analyze_file(&path, &crate::ScanOptions::default());
    assert_eq!(file.error, None);
    assert_eq!(file.real_bit_depth, Some(24));
    assert!(!file.detections.upscaling);
    let pcm = crate::decode::decode_to_pcm(&path).unwrap();
    assert_eq!(pcm.samples.len(), 2048);
    for (sample, integer) in pcm.samples.iter().zip(-1024..1024) {
        assert_eq!(*sample, integer as f32 / 8_388_608.0);
    }
}

#[test]
fn a_late_hybrid_block_or_truncated_header_cannot_supply_integer_evidence() {
    let mut bytes = std::fs::read(fixture("track.wv")).unwrap();
    let second = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize + 8;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("partial.wv");
    bytes[second + 24] |= 8;
    for data in [&bytes[..], &bytes[..second + 31]] {
        std::fs::write(&path, data).unwrap();
        assert!(crate::decode::wavpack::normalization(&path, 16, &|| false).is_err());
    }
}
#[test]
fn shared_additional_spectral_decoders_count_actual_frames_and_preserve_the_source() {
    for (name, rate, channels, frames) in [
        ("track.wv", 44100, 2, 44100),
        ("ramp.ape", 44100, 2, 132300),
        ("silence-3950.ape", 44100, 2, 882000),
        ("silence-3970.ape", 44100, 2, 882000),
        ("tone-sv8.mpc", 44100, 2, 44113),
    ] {
        let path = fixture(name);
        let before = std::fs::read(&path).unwrap();
        let basic = probe_info(&path).unwrap().unwrap();
        assert_eq!((basic.sample_rate, basic.channels), (rate, channels));
        let mut samples = 0;
        let (info, count) = crate::decode::visit_pcm(
            &path,
            &mut |pcm| {
                assert!(pcm.iter().all(|v| v.is_finite()));
                samples += pcm.len();
                Ok(())
            },
            &|| false,
        )
        .unwrap();
        assert_eq!(
            (info.sample_rate, info.channels, count, samples),
            (rate, channels, frames, frames as usize * channels),
            "{name}"
        );
        let (image, _) = crate::spectrogram::analyze_file(
            &path,
            &crate::spectrogram::AnalysisOptions {
                width: 64,
                height: 32,
                ..Default::default()
            },
            None,
            &|| false,
        )
        .unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(image.signal().frames, frames);
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}
#[test]
fn cancelled_additional_visits_never_call_the_sink_again() {
    for name in ["track.wv", "ramp.ape", "silence-3970.ape", "tone-sv8.mpc"] {
        let retired = std::cell::Cell::new(false);
        let calls = std::cell::Cell::new(0);
        let result = crate::decode::visit_pcm(
            &fixture(name),
            &mut |_| {
                calls.set(calls.get() + 1);
                retired.set(true);
                Ok(())
            },
            &|| retired.get(),
        );
        assert!(result.is_err(), "{name}");
        assert_eq!(calls.get(), 1);
        assert!(
            crate::decode::visit_pcm(&fixture(name), &mut |_| panic!("retired sink"), &|| true)
                .is_err()
        );
    }
}
#[test]
fn additional_codec_metadata_does_not_invent_integer_precision_for_lossy_audio() {
    for (name, bits) in [
        ("track.wv", Some(16)),
        ("ramp.ape", Some(16)),
        ("tone-sv8.mpc", None),
    ] {
        assert_eq!(
            probe_info(&fixture(name)).unwrap().unwrap().bits,
            bits,
            "{name}"
        );
    }
}

#[test]
fn malformed_musepack_seek_metadata_never_reaches_spectral_decoding() {
    let path = fixture("musepack-invalid-seek.mpc");
    let before = std::fs::read(&path).unwrap();
    assert!(probe_info(&path).is_err());
    let mut called = false;
    assert!(crate::decode::visit_pcm(
        &path,
        &mut |_| {
            called = true;
            Ok(())
        },
        &|| false
    )
    .is_err());
    assert!(!called);
    assert!(crate::spectrogram::analyze_file(
        &path,
        &crate::spectrogram::AnalysisOptions {
            width: 64,
            height: 32,
            ..Default::default()
        },
        None,
        &|| false
    )
    .is_err());
    assert_eq!(std::fs::read(path).unwrap(), before);
}

#[test]
fn inconsistent_wavpack_clocks_cannot_publish_pcm_or_a_spectrogram() {
    let directory = tempfile::tempdir().unwrap();
    let mut bytes = std::fs::read(fixture("track.wv")).unwrap();
    let second = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize + 8;
    let flags = u32::from_le_bytes(bytes[second + 24..second + 28].try_into().unwrap());
    bytes[second + 24..second + 28]
        .copy_from_slice(&((flags & !(15 << 23)) | (10 << 23)).to_le_bytes());
    let path = directory.path().join("changed.wv");
    std::fs::write(&path, &bytes).unwrap();
    assert!(probe_info(&path).is_err());
    assert!(crate::decode::visit_pcm(
        &path,
        &mut |_| panic!("inconsistent WavPack must not publish PCM"),
        &|| false
    )
    .is_err());
    assert!(crate::spectrogram::analyze_file(
        &path,
        &crate::spectrogram::AnalysisOptions {
            width: 64,
            height: 32,
            ..Default::default()
        },
        None,
        &|| false
    )
    .is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

fn assert_native_refusal(name: &str, bytes: &[u8]) {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join(name);
    std::fs::write(&path, bytes).unwrap();
    assert!(probe_info(&path).is_err());
    assert!(crate::decode::visit_pcm(
        &path,
        &mut |_| panic!("invalid native source must not publish PCM"),
        &|| false
    )
    .is_err());
    assert!(crate::spectrogram::analyze_file(
        &path,
        &crate::spectrogram::AnalysisOptions {
            width: 64,
            height: 32,
            ..Default::default()
        },
        None,
        &|| false
    )
    .is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

#[test]
fn truncated_musepack_seek_entries_cannot_reach_the_spectral_decoder() {
    let mut bytes = std::fs::read(fixture("tone-sv8.mpc")).unwrap();
    bytes[17] &= 0xf8;
    let checksum = crc32fast::hash(&bytes[11..18]);
    bytes[7..11].copy_from_slice(&checksum.to_be_bytes());
    bytes.splice(
        11564..11570,
        b"ST\x09\x28\x00\x00\x00\x00\x00".iter().copied(),
    );
    assert_native_refusal("truncated-table.mpc", &bytes);
}

#[test]
fn zero_frame_sv7_headers_cannot_reach_pcm_or_spectral_decoding() {
    let mut bytes = vec![0; 64];
    bytes[..4].copy_from_slice(b"MP+\x07");
    bytes[8..12].copy_from_slice(&0x01000000u32.to_le_bytes());
    assert_native_refusal("zero-frames.mpc", &bytes);
}

#[test]
fn changing_wavpack_precision_cannot_publish_a_misscaled_spectrogram() {
    let mut bytes = std::fs::read(fixture("track.wv")).unwrap();
    let second = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize + 8;
    let flags = u32::from_le_bytes(bytes[second + 24..second + 28].try_into().unwrap());
    bytes[second + 24..second + 28].copy_from_slice(&(flags | (1 << 13)).to_le_bytes());
    assert_native_refusal("changed-depth.wv", &bytes);
}

fn wavpack_with_custom_clocks(rates: [Option<u32>; 2]) -> Vec<u8> {
    let original = std::fs::read(fixture("track.wv")).unwrap();
    let mut at = 0;
    let mut bytes = Vec::new();
    for rate in rates {
        let size = u32::from_le_bytes(original[at + 4..at + 8].try_into().unwrap()) as usize + 8;
        let mut block = original[at..at + size].to_vec();
        at += size;
        if let Some(rate) = rate {
            let flags = u32::from_le_bytes(block[24..28].try_into().unwrap());
            block[24..28].copy_from_slice(&((flags & !(15 << 23)) | (15 << 23)).to_le_bytes());
            let mut metadata = vec![0x67, 2];
            metadata.extend_from_slice(&rate.to_le_bytes()[..3]);
            metadata.push(0);
            block.splice(32..32, metadata);
            block[4..8].copy_from_slice(&((size - 8 + 6) as u32).to_le_bytes());
        }
        bytes.extend(block);
    }
    bytes.extend_from_slice(&original[at..]);
    bytes
}

#[test]
fn conflicting_custom_wavpack_clocks_cannot_publish_pcm_or_a_spectrogram() {
    assert_native_refusal(
        "changed-custom-rate.wv",
        &wavpack_with_custom_clocks([Some(43210), Some(47654)]),
    );
}

#[test]
fn equivalent_wavpack_clocks_keep_actual_spectral_rate_and_frame_count() {
    let directory = tempfile::tempdir().unwrap();
    for (rates, expected) in [
        ([Some(43210), Some(43210)], 43210),
        ([None, Some(44100)], 44100),
    ] {
        let path = directory.path().join("same-clock.wv");
        std::fs::write(&path, wavpack_with_custom_clocks(rates)).unwrap();
        assert_eq!(probe_info(&path).unwrap().unwrap().sample_rate, expected);
        let (image, info) = crate::spectrogram::analyze_file(
            &path,
            &crate::spectrogram::AnalysisOptions {
                width: 64,
                height: 32,
                ..Default::default()
            },
            None,
            &|| false,
        )
        .unwrap();
        assert_eq!(info.sample_rate, expected);
        assert_eq!(image.signal().sample_rate, expected);
        assert_eq!(image.signal().frames, 44100);
    }
}

#[test]
fn historical_ape_preview_preserves_pcm_and_spectral_crc_errors_stay_errors() {
    let path = fixture("silence-3970.ape");
    let mut reader = crate::decode::PcmStreamDecoder::open(&path).unwrap();
    let mut count = 0;
    while let Some(pcm) = reader.next_chunk().unwrap() {
        assert!(pcm.iter().all(|v| *v == 0.0));
        count += pcm.len() / 2;
    }
    assert_eq!(count, 882000);
    let mut bytes = std::fs::read(&path).unwrap();
    bytes[44] ^= 1;
    let file = std::env::temp_dir().join(format!("fc-legacy-crc-{}.ape", std::process::id()));
    std::fs::write(&file, &bytes).unwrap();
    let mut called = false;
    assert!(crate::decode::visit_pcm(
        &file,
        &mut |_| {
            called = true;
            Ok(())
        },
        &|| false
    )
    .is_err());
    assert!(!called);
    assert!(crate::spectrogram::analyze_file(
        &file,
        &crate::spectrogram::AnalysisOptions {
            width: 64,
            height: 32,
            ..Default::default()
        },
        None,
        &|| false
    )
    .is_err());
    assert_eq!(std::fs::read(&file).unwrap(), bytes);
    std::fs::remove_file(file).unwrap();
}

#[test]
fn bundled_native_notices_match_the_linked_shared_decoders() {
    assert_eq!(
        include_str!("../../../../THIRD_PARTY_NOTICES.txt"),
        aede_audio::native::THIRD_PARTY_NOTICES
    );
}

#[test]
fn withdrawn_speex_profiles_are_refused_without_publishing_pcm() {
    for name in ["speex-nb.spx", "speex-wb.spx", "speex-uwb.spx"] {
        let path = fixture(name);
        assert!(probe_info(&path).unwrap().is_none());
        assert!(crate::decode::visit_pcm(
            &path,
            &mut |_| panic!("unsupported codec published PCM"),
            &|| false
        )
        .is_err());
        assert!(crate::decode::PcmStreamDecoder::open(&path).is_err());
        assert!(
            crate::spectrogram::analyze_file(&path, &Default::default(), None, &|| false).is_err()
        );
        assert!(!crate::is_supported_audio(&path));
    }
}
