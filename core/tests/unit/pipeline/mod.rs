use super::*;
use crate::analysis::detections::Detections;
use crate::types::ClippingInfo;

/// Hi-res-on-paper specs (96 kHz/24-bit) with everything else clean —
/// only `codec` varies between the test cases below.
fn hires_pcm(codec: Option<&str>) -> FileAnalysis {
    FileAnalysis {
        album_loudness: None,
        decoder_provenance: None,
        analyses_run: None,
        path: "/music/a.m4a".into(),
        file_name: "a.m4a".into(),
        format: "ALAC/MP4".into(),
        codec: codec.map(str::to_string),
        ext_mismatch: false,
        sample_rate: 96_000,
        channels: 2,
        declared_bits: Some(24),
        duration_secs: 200.0,
        size_bytes: 40_000_000,
        samples_per_channel: None,
        bitrate_kbps: None,
        lossy_bandwidth_checked: false,
        lossy_bandwidth_hint: None,
        band_edge: None,
        bitrate_estimate: None,
        modified_unix: None,
        modified_subsec_nanos: None,
        detections: Detections {
            upscaling: false,
            upsampling: false,
            transcoding: false,
            transcode_signatures: None,
            lossy: false,
            detail: String::new(),
            summary: "Clean".into(),
        },
        signal_revision: Some(crate::provenance::SIGNAL_REVISION),
        cutoff_hz: None,
        cutoff_ratio: None,
        spectral_rolloff_85_hz: None,
        real_bit_depth: Some(24),
        bit_depth_evidence: None,
        bit_depth_revision: None,
        lattice_score: None,
        fake_stereo: Some(false),
        phase_correlation: Some(0.8),
        phase_inverted: Some(false),
        stereo_balance: None,
        stereo_side_mid: None,
        stereo_mid_side_energy: None,
        high_frequency_stereo: None,
        dc_offset: None,
        local_phase: None,
        badge: None,
        clipping: ClippingInfo::unmeasured(),
        rms_dbfs: None,
        pcm_range: None,
        noise_floor: None,
        crest_factor_db: None,
        dr_db: Some(14.0),
        integrated_lufs: Some(-23.0),
        loudness_peaks: None,
        loudness_range_lu: Some(10.0),
        discontinuities: None,
        flac_md5: None,
        file_md5: None,
        file_crc32: None,
        error: None,
    }
}

#[test]
fn malformed_stereo_has_no_channel_mode_in_the_report() {
    let selection = crate::AnalysisSelection::from_names(["stereo"]).unwrap();
    let mut analyzer =
        crate::analysis::analyzer::StreamAnalyzer::new_selected(2, 96_000, selection);
    analyzer.push_frame(&[0.5, 0.125], None);
    analyzer.push_frame(&[f32::NAN, 0.0], None);
    let mut file = hires_pcm(None);
    measurements::apply_signal(&mut file, &analyzer.finish(96_000, None));
    assert!(file.samples_per_channel.is_none());
    assert!(file.fake_stereo.is_none());
}

/// The bug this backstop exists for: an AAC stream sitting in an `.m4a`
/// container (extension/container implying ALAC, i.e. lossless) must
/// never earn a Hi-Res badge just because its declared specs look
/// hi-res — the codec itself says lossy, full stop.
#[test]
fn hires_badge_refuses_a_known_lossy_codec() {
    assert_eq!(hires_badge(&hires_pcm(Some("AAC")), None), None);
    assert_eq!(hires_badge(&hires_pcm(Some("MP3")), None), None);
}

/// Same specs, lossless (or unresolved — FLAC/DSD always report `codec:
/// None`) codec: the guard must not become a blanket "no badge for a
/// multi-codec container" rule.
#[test]
fn hires_badge_still_grants_lossless_codecs() {
    assert_eq!(
        hires_badge(&hires_pcm(Some("ALAC")), None),
        Some("Hi-Res".to_string())
    );
    assert_eq!(
        hires_badge(&hires_pcm(None), None),
        Some("Hi-Res".to_string())
    );
}

fn lossy_fixture(name: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

#[test]
fn lossy_codec_is_neutral_and_keeps_signal_measurements() {
    for name in [
        "lossy-bandwidth/limited-320.mp3",
        "native-aac/stereo48.m4a",
        "native-aac/mono441.aac",
        "native-opus/opus-stereo.opus",
        "native-extra/tone-sv8.mpc",
    ] {
        let file = analyze_file(&lossy_fixture(name), &ScanOptions::default());
        assert_eq!(file.error, None, "{name}");
        assert_eq!(file.detections.display_status(), "Lossy", "{name}");
        assert!(file.cutoff_hz.is_some(), "{name}");
        assert_eq!(file.lattice_score, None, "{name}");
        assert!(!file.detections.transcoding, "{name}");
        assert!(file.badge.is_none(), "{name}");
    }
    let file = analyze_file(
        &lossy_fixture("native-alac/stereo24.m4a"),
        &ScanOptions::default(),
    );
    assert_eq!(file.codec.as_deref(), Some("ALAC"));
    assert!(!file.detections.lossy);
    assert!(file.lossy_bandwidth_hint.is_none());
}

#[test]
fn bandwidth_hint_uses_both_codec_bitrate_and_the_measured_cutoff() {
    for (name, expected) in [
        ("limited-320.mp3", true),
        ("limited-128.mp3", false),
        ("full-320.mp3", false),
    ] {
        let path = lossy_fixture(&format!("lossy-bandwidth/{name}"));
        let file = analyze_file(&path, &ScanOptions::default());
        assert_eq!(file.error, None, "{name}");
        assert!(file.lossy_bandwidth_checked, "{name}");
        let decoded = decode::decode_and_analyze(&path).unwrap();
        let summary = decoded
            .analyzer
            .finish(decoded.sample_rate, decoded.declared_bits);
        assert_eq!(
            file.lossy_bandwidth_hint.is_some(),
            expected,
            "{name}: cutoff {} Hz, drop {} dB, above {} dB",
            summary.cutoff_hz,
            summary.cliff_db,
            summary.above_db
        );
        if let Some(hint) = file.lossy_bandwidth_hint {
            assert!(
                (319..=321).contains(&hint.audio_bitrate_kbps),
                "{name}: {} kbps",
                hint.audio_bitrate_kbps
            );
            assert!((15_000.0..=17_000.0).contains(&hint.cutoff_hz), "{name}");
        }
    }
}

#[test]
fn a_320_kbps_mp3_with_a_16_khz_bandwidth_is_estimated_lower() {
    use crate::analysis::bitrate_estimate::EstimateBasis;
    // The fixtures' README records the encoder lowpass: 16 kHz for both
    // limited files, 20.5 kHz for the full one.
    for (name, bitrate, estimate) in [
        ("limited-320.mp3", 320, None),
        ("limited-128.mp3", 128, Some(128)),
        ("full-320.mp3", 320, Some(320)),
    ] {
        let file = analyze_file(
            &lossy_fixture(&format!("lossy-bandwidth/{name}")),
            &ScanOptions::default(),
        );
        assert_eq!(file.bitrate_kbps, Some(bitrate), "{name}");
        let found = file.bitrate_estimate.expect(name);
        if let Some(kbps) = estimate {
            assert_eq!(found.kbps, kbps, "{name}: {:?}", file.band_edge);
            assert_eq!(found.basis, EstimateBasis::Consistent, "{name}");
        } else {
            assert!(found.kbps <= 128, "{name}: {found:?} {:?}", file.band_edge);
            assert_eq!(found.basis, EstimateBasis::Lower, "{name}");
        }
    }
}

/// Every format gets a pair of numbers, and they agree on genuine files.
#[test]
fn every_format_has_a_bitrate_and_an_estimate() {
    for name in [
        "native-aac/stereo48.m4a",
        "native-aac/mono441.aac",
        "native-opus/opus-stereo.opus",
        "native-extra/tone-sv8.mpc",
        "native-extra/ramp.ape",
        "native-extra/track.wv",
        "native-alac/stereo24.m4a",
        "native-disc/stereo64.dff",
        "flac-integrity/spectrogram-24-streaminfo.flac",
    ] {
        let file = analyze_file(&lossy_fixture(name), &ScanOptions::default());
        assert_eq!(file.error, None, "{name}");
        let bitrate = file.bitrate_kbps.expect(name);
        assert!(bitrate > 0, "{name}");
        let estimate = file.bitrate_estimate.expect(name);
        assert_eq!(estimate.kbps, bitrate, "{name}: {estimate:?}");
    }
}

/// A cover used to raise the bitrate, so an honest file next to its estimate
/// looked inflated.
#[test]
fn a_large_flac_cover_does_not_raise_the_bitrate() {
    let source = std::fs::read(lossy_fixture(
        "flac-integrity/spectrogram-24-streaminfo.flac",
    ))
    .unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cover.flac");
    let plain = dir.path().join("plain.flac");
    std::fs::write(&plain, &source).unwrap();
    // Slip a 1 MiB PICTURE block in right behind STREAMINFO (4 + 4 + 34).
    let picture = 1 << 20;
    let mut covered = source[..42].to_vec();
    let last = covered[4] & 0x80;
    covered[4] &= 0x7f;
    covered.push(6 | last);
    covered.extend_from_slice(&u32::to_be_bytes(picture)[1..]);
    covered.resize(covered.len() + picture as usize, 0);
    covered.extend_from_slice(&source[42..]);
    std::fs::write(&path, covered).unwrap();

    let expected = analyze_file(&plain, &ScanOptions::default());
    let file = analyze_file(&path, &ScanOptions::default());
    assert_eq!(file.error, None);
    assert!(expected.bitrate_kbps.is_some());
    assert_eq!(file.bitrate_kbps, expected.bitrate_kbps);
}

#[test]
fn id3_padding_cannot_turn_a_low_bitrate_stream_into_a_bandwidth_hint() {
    let source = std::fs::read(lossy_fixture("lossy-bandwidth/limited-128.mp3")).unwrap();
    assert_eq!(&source[..3], b"ID3");
    let tag_size = source[6..10]
        .iter()
        .fold(0usize, |size, byte| size * 128 + usize::from(*byte));
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("padding.mp3");
    let new_tag_size = 128 * 1024;
    let mut padded = b"ID3\x04\x00\x00\x00\x08\x00\x00".to_vec();
    padded.resize(10 + new_tag_size, 0);
    padded.extend_from_slice(&source[10 + tag_size..]);
    std::fs::write(&path, padded).unwrap();

    let file = analyze_file(&path, &ScanOptions::default());
    assert_eq!(file.error, None);
    // The padding triples the file, not the bitrate of its audio.
    assert_eq!(file.bitrate_kbps, Some(128));
    assert!(file.size_bytes as f64 * 8.0 / file.duration_secs / 1000.0 >= 320.0);
    assert!(file.lossy_bandwidth_hint.is_none());
}

#[test]
fn aac_bandwidth_hint_ignores_weak_residue_beyond_the_effective_cutoff() {
    let path = lossy_fixture("lossy-bandwidth/limited-source-320.aac");
    let file = analyze_file(&path, &ScanOptions::default());
    assert_eq!(file.error, None);
    assert_eq!(file.detections.display_status(), "Lossy");
    assert!(file.cutoff_hz.unwrap() > 20_000.0);
    let hint = file.lossy_bandwidth_hint.unwrap();
    assert!((15_000.0..=17_000.0).contains(&hint.cutoff_hz));
    assert!((280..=350).contains(&hint.audio_bitrate_kbps));
}

#[test]
fn replacing_a_track_between_fingerprinting_and_decoding_discards_mixed_results() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{Duration, UNIX_EPOCH};

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("track.mp3");
    let previous = std::fs::read(lossy_fixture("lossy-bandwidth/limited-320.mp3")).unwrap();
    let replacement = std::fs::read(lossy_fixture("lossy-bandwidth/full-320.mp3")).unwrap();
    assert_eq!(previous.len(), replacement.len());
    let write = |bytes, seconds| {
        std::fs::write(&path, bytes).unwrap();
        std::fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_times(
                std::fs::FileTimes::new().set_modified(UNIX_EPOCH + Duration::from_secs(seconds)),
            )
            .unwrap();
    };
    write(&previous, 1_700_000_000);
    let checks = AtomicUsize::new(0);
    let result = analyze_file_cancellable(&path, &ScanOptions::default(), &|| {
        // The small fixture takes one read and an EOF read. Replace it just
        // after fingerprinting has rechecked the old file, before decoding.
        if checks.fetch_add(1, Ordering::Relaxed) == 4 {
            write(&replacement, 1_700_000_001);
        }
        false
    });

    assert!(result
        .error
        .as_deref()
        .unwrap()
        .contains("changed during analysis"));
    assert_eq!(result.modified_unix, Some(1_700_000_001));
    assert!(result.file_md5.is_none());
    assert!(result.file_crc32.is_none());
    assert!(result.cutoff_hz.is_none());
    assert!(result.lossy_bandwidth_hint.is_none());
    assert_eq!(std::fs::read(path).unwrap(), replacement);
}

#[cfg(unix)]
#[test]
fn a_same_size_edit_with_restored_mtime_gets_fresh_pcm_and_fingerprints() {
    use std::sync::atomic::{AtomicUsize, Ordering};

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("track.mp3");
    let original = lossy_fixture("lossy-bandwidth/limited-320.mp3");
    let replacement = lossy_fixture("lossy-bandwidth/full-320.mp3");
    std::fs::copy(&original, &path).unwrap();
    let before = path.metadata().unwrap();
    let original_digest = crate::hash::file_digest(&original).unwrap();
    let expected = analyze_file(&replacement, &ScanOptions::default());
    assert_ne!(expected.file_crc32.as_ref(), Some(&original_digest.crc32));
    let checks = AtomicUsize::new(0);
    let result = analyze_file_cancellable(&path, &ScanOptions::default(), &|| {
        if checks.fetch_add(1, Ordering::Relaxed) == 4 {
            let mut file = std::fs::File::create(&path).unwrap();
            std::io::copy(&mut std::fs::File::open(&replacement).unwrap(), &mut file).unwrap();
            file.set_times(std::fs::FileTimes::new().set_modified(before.modified().unwrap()))
                .unwrap();
        }
        false
    });
    let after = path.metadata().unwrap();
    assert!(crate::hash::same_file_and_mtime(&before, &after));
    assert!(!crate::hash::same_source(&before, &after));
    assert_eq!(result.error, None);
    assert_eq!(result.cutoff_hz, expected.cutoff_hz);
    assert_eq!(result.file_crc32, expected.file_crc32);
}

#[cfg(target_os = "macos")]
#[test]
fn a_macos_extended_attribute_during_analysis_does_not_invalidate_the_track() {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    use std::sync::atomic::{AtomicUsize, Ordering};

    // Cover a metadata change during hashing and one after fingerprinting returns.
    for update_at in [2, 4] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("track.flac");
        std::fs::copy(
            lossy_fixture("flac-integrity/spectrogram-24-streaminfo.flac"),
            &path,
        )
        .unwrap();
        let expected = crate::hash::file_digest(&path).unwrap();
        let before = path.metadata().unwrap();
        let filename = CString::new(path.as_os_str().as_bytes()).unwrap();
        let checks = AtomicUsize::new(0);
        let result = analyze_file_cancellable(&path, &ScanOptions::default(), &|| {
            if checks.fetch_add(1, Ordering::Relaxed) == update_at {
                let value = b"selected";
                // Both pointers remain valid for the duration of this call.
                let updated = unsafe {
                    libc::setxattr(
                        filename.as_ptr(),
                        c"com.flaccompagnon.test-selection".as_ptr(),
                        value.as_ptr().cast(),
                        value.len(),
                        0,
                        0,
                    )
                };
                assert_eq!(updated, 0, "{}", std::io::Error::last_os_error());
            }
            false
        });
        let after = path.metadata().unwrap();
        assert_eq!(before.modified().unwrap(), after.modified().unwrap());
        assert!(!crate::hash::same_source(&before, &after));
        assert_eq!(crate::hash::file_digest(&path).unwrap(), expected);
        assert_eq!(result.error, None);
        assert_eq!(result.file_crc32, Some(expected.crc32));
        assert_eq!(result.flac_md5, Some(FlacMd5Status::Match));
    }
}

#[test]
fn cancelling_during_primary_decode_discards_pcm_and_flac_measurements() {
    use std::sync::atomic::{AtomicUsize, Ordering};

    let selection = AnalysisSelection::from_names(["spectrum"]).unwrap();
    for name in [
        "native-aac/stereo48.m4a",
        "flac-integrity/spectrogram-24-streaminfo.flac",
    ] {
        let checks = AtomicUsize::new(0);
        let result = analyze_selected_cancellable(
            &lossy_fixture(name),
            &ScanOptions::default(),
            selection,
            &|| checks.fetch_add(1, Ordering::Relaxed) >= 2,
        );
        assert!(result.error.unwrap().contains("cancelled"), "{name}");
        assert!(result.cutoff_hz.is_none(), "{name}");
    }
}
