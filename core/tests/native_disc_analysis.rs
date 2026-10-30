use flaccompagnon_core::{analyze_file, is_supported_audio, spectrogram, ScanOptions};
use std::path::{Path, PathBuf};
fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/native-disc")
        .join(name)
}
#[test]
fn dst_content_and_spectral_generation_use_native_shared_decoding() {
    for (name, rate, channels) in [
        ("stereo64.dff", 2_822_400, 2),
        ("stereo128.dff", 5_644_800, 2),
        ("stereo256.dff", 11_289_600, 2),
        ("surround5-64.dff", 2_822_400, 5),
        ("surround6-64.dff", 2_822_400, 6),
    ] {
        let path = fixture(name);
        let before = std::fs::read(&path).unwrap();
        let report = analyze_file(&path, &ScanOptions::default());
        assert!(report.error.is_none(), "{name}: {:?}", report.error);
        assert!(report.cutoff_hz.is_some(), "{name}: no content analysis");
        assert!(!report.badge.as_deref().unwrap_or("").contains("unverified"));
        let options = spectrogram::AnalysisOptions {
            width: 32,
            height: 33,
            fft_size: Some(256),
            ..Default::default()
        };
        let (data, info) = spectrogram::analyze_file(&path, &options, None, &|| false).unwrap();
        assert_eq!(info.sample_rate, rate / 8);
        assert_eq!(info.channels, channels);
        assert_eq!(data.signal().frames, u64::from(rate) / 200);
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}
#[test]
fn sacd_images_are_admitted_and_measured_without_extraction() {
    for name in [
        "raw-stereo.iso",
        "raw-stereo-16.iso",
        "dst-stereo.iso",
        "dual-area.iso",
    ] {
        let path = fixture(name);
        let before = std::fs::read(&path).unwrap();
        assert!(is_supported_audio(&path), "{name}");
        let report = analyze_file(&path, &ScanOptions::default());
        assert!(report.error.is_none(), "{name}: {:?}", report.error);
        assert_eq!(report.sample_rate, 2_822_400);
        assert_eq!(report.channels, 2);
        assert!((report.duration_secs - 0.08).abs() < 1e-9);
        assert!(report.cutoff_hz.is_some());
        let options = spectrogram::AnalysisOptions {
            width: 32,
            height: 33,
            fft_size: Some(256),
            ..Default::default()
        };
        let (data, info) = spectrogram::analyze_file(&path, &options, None, &|| false).unwrap();
        assert_eq!(info.sample_rate, 352800);
        assert_eq!(data.signal().frames, 28224);
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}

#[test]
fn sacd_track_envelopes_and_spectra_share_checked_boundaries() {
    use flaccompagnon_core::{dsd::SacdSelection, waveform};
    let path = fixture("dual-area.iso");
    let mut file = std::fs::File::open(&path).unwrap();
    let image = aede_audio::dsd::sacd::Image::from_file(&mut file).unwrap();
    let options = spectrogram::AnalysisOptions {
        width: 32,
        height: 33,
        fft_size: Some(256),
        ..Default::default()
    };
    for (area, a) in image.areas.iter().enumerate() {
        for (track, t) in a.tracks.iter().enumerate() {
            let selection = SacdSelection {
                area,
                track,
                first_frame: t.start_frame,
                frames: t.frames,
            };
            let (data, info) =
                spectrogram::analyze_sacd_selection(&path, selection, &options, &|| false).unwrap();
            assert_eq!(data.signal().frames, if track == 0 { 9408 } else { 18816 });
            assert_eq!(info.channels, a.channels);
            let wave = waveform::analyze_sacd_selection(&path, selection, &|| false).unwrap();
            assert_eq!(wave.duration_ms, if track == 0 { 26 } else { 53 });
            assert!(!wave.peaks.is_empty());
            let mut stale = selection;
            stale.frames += 1;
            assert!(waveform::analyze_sacd_selection(&path, stale, &|| false).is_err());
            assert!(
                spectrogram::analyze_sacd_selection(&path, stale, &options, &|| false).is_err()
            );
        }
    }
}
#[test]
fn invalid_or_cancelled_disc_content_never_yields_completed_measurements() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("invalid.dff");
    let mut bytes = std::fs::read(fixture("stereo64.dff")).unwrap();
    bytes.truncate(bytes.len() - 11);
    std::fs::write(&path, &bytes).unwrap();
    assert!(analyze_file(&path, &ScanOptions::default()).error.is_some());
    assert!(spectrogram::analyze_file(&path, &Default::default(), None, &|| false).is_err());
    assert!(
        flaccompagnon_core::waveform::analyze_file(&fixture("dst-stereo.iso"), None, &|| true)
            .is_err()
    );
}

#[test]
fn old_header_only_disc_rows_cannot_supply_current_measurements() {
    for format in ["DSD64", "DSD128", "SACD", "DFF"] {
        assert!(!flaccompagnon_core::provenance::decoder_is_current(
            format, None, 2, None, None
        ));
    }
    let row = analyze_file(&fixture("stereo64.dff"), &ScanOptions::default());
    assert!(row.decoder_is_current());
}

#[test]
fn a_late_dst_crc_failure_discards_the_valid_prefix() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("crc.dff");
    let mut bytes = std::fs::read(fixture("stereo64.dff")).unwrap();
    let crc = bytes.windows(4).rposition(|s| s == b"DSTC").unwrap();
    bytes[crc + 12] ^= 1;
    std::fs::write(&path, &bytes).unwrap();
    let report = analyze_file(&path, &ScanOptions::default());
    assert!(report.error.is_some());
    assert!(report.cutoff_hz.is_none() && report.badge.is_none());
    assert!(spectrogram::analyze_file(&path, &Default::default(), None, &|| false).is_err());
    assert!(flaccompagnon_core::waveform::analyze_file(&path, None, &|| false).is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}
#[test]
fn sacd_signature_wins_over_a_misleading_pcm_extension() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("image.flac");
    std::fs::copy(fixture("dst-stereo.iso"), &path).unwrap();
    assert!(!spectrogram::requires_dsd_decoder(&path));
    let report = analyze_file(&path, &ScanOptions::default());
    assert!(report.error.is_none());
    assert!(report.cutoff_hz.is_some());
    assert_eq!(report.sample_rate, 2_822_400);
    assert!(report.ext_mismatch);
    assert!(spectrogram::analyze_file(
        &path,
        &spectrogram::AnalysisOptions {
            width: 32,
            height: 33,
            fft_size: Some(256),
            ..Default::default()
        },
        None,
        &|| false
    )
    .is_ok());
}

#[test]
fn dst_inspection_retains_the_declared_programme_duration() {
    for name in ["stereo64.dff", "stereo128.dff", "stereo256.dff"] {
        let path = fixture(name);
        let before = std::fs::read(&path).unwrap();
        let info = flaccompagnon_core::dsd::parse(&path).unwrap();
        assert!((info.duration_secs() - 0.04).abs() < 1e-9);
        assert_eq!(info.sample_count, Some(u64::from(info.sample_rate) / 25));
        let report = analyze_file(&path, &ScanOptions::default());
        assert!(report.error.is_none());
        assert!((report.duration_secs - 0.04).abs() < 1e-9);
        assert_eq!(std::fs::read(path).unwrap(), before);
    }
}
#[test]
fn metadata_only_dst_rejects_invalid_declared_frame_counts() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("invalid-count.dff");
    let original = std::fs::read(fixture("stereo64.dff")).unwrap();
    let at = original.windows(4).position(|v| v == b"FRTE").unwrap() + 12;
    for count in [0u32, 4] {
        let mut bytes = original.clone();
        bytes[at..at + 4].copy_from_slice(&count.to_be_bytes());
        std::fs::write(&path, &bytes).unwrap();
        assert!(flaccompagnon_core::dsd::parse(&path).is_err());
    }
}
