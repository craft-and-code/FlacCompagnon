use super::*;

fn fixture(path: &Path) {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 48000,
        bits_per_sample: 24,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).unwrap();
    for frame in 0..4096 {
        let sample =
            ((std::f64::consts::TAU * 3000.0 * frame as f64 / 48000.0).sin() * 2_097_152.0) as i32;
        writer.write_sample(sample).unwrap();
        writer.write_sample(-sample).unwrap();
    }
    writer.finalize().unwrap();
}

#[test]
fn native_spectrogram_needs_no_ffmpeg_and_preserves_opposed_channels() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("opposed.wav");
    fixture(&path);
    let before = std::fs::read(&path).unwrap();
    let options = AnalysisOptions {
        width: 80,
        height: 257,
        fft_size: Some(512),
        ..Default::default()
    };
    let (data, info) = analyze_file(&path, &options, None, &|| false).unwrap();
    assert_eq!(data.signal().frames, 4096);
    assert_eq!(info.bits, Some(24));
    assert!((data.level_db(40, 32).unwrap() + 12.041199826559248).abs() < 0.001);
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[test]
fn spectrograms_use_the_audio_container_when_the_filename_has_a_different_extension() {
    let dir = tempfile::tempdir().unwrap();
    let disguised_wave = dir.path().join("wave.flac");
    fixture(&disguised_wave);
    let (data, info) = analyze_file(&disguised_wave, &AnalysisOptions::default(), None, &|| {
        false
    })
    .unwrap();
    assert_eq!(info.format, "WAV");
    assert_eq!(
        (data.signal().frames, info.channels, info.bits),
        (4096, 2, Some(24))
    );

    let disguised_flac = dir.path().join("flac.wav");
    std::fs::write(
        &disguised_flac,
        include_bytes!("../fixtures/flac-integrity/spectrogram-24-streaminfo.flac"),
    )
    .unwrap();
    let (data, info) = analyze_file(&disguised_flac, &AnalysisOptions::default(), None, &|| {
        false
    })
    .unwrap();
    assert_eq!(info.format, "FLAC");
    assert_eq!(
        (data.signal().frames, info.channels, info.bits),
        (1920, 1, Some(24))
    );
}

#[test]
fn truncated_audio_and_malformed_files_are_rejected() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("truncated.wav");
    fixture(&path);
    let bytes = std::fs::read(&path).unwrap();
    std::fs::write(&path, &bytes[..bytes.len() - 600]).unwrap();
    assert!(analyze_file(&path, &AnalysisOptions::default(), None, &|| false).is_err());
    std::fs::write(&path, b"not an audio file").unwrap();
    assert!(analyze_file(&path, &AnalysisOptions::default(), None, &|| false).is_err());
}

#[test]
fn png_spectrum_rejects_replacement_during_the_final_columns() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("opposed.wav");
    fixture(&path);
    // This fixture ends before the first full FFT window, so the decoder has already closed it.
    let options = AnalysisOptions {
        width: 80,
        height: 257,
        fft_size: Some(16384),
        ..Default::default()
    };
    let sink = |event: crate::inspection::PreviewEvent<'_>| {
        if matches!(event, crate::inspection::PreviewEvent::Columns { .. }) {
            std::fs::write(&path, b"replacement").unwrap();
        }
    };
    let error =
        analyze_file_with_preview(&path, &options, None, Some(&sink), &|| false).unwrap_err();
    assert!(error.to_string().contains("audio source changed"));
}

#[test]
fn cancellation_stops_before_opening_the_source() {
    assert!(analyze_file(
        Path::new("absent.wav"),
        &AnalysisOptions::default(),
        None,
        &|| true
    )
    .unwrap_err()
    .to_string()
    .contains("cancelled"));
}

#[test]
fn shared_native_opus_feeds_analysis_and_spectrograms_without_ffmpeg() {
    for (name, channels, frames) in [
        ("opus-mono.opus", 1, 12037),
        ("opus-stereo.opus", 2, 48013),
        ("opus-family1-1.opus", 1, 12037),
        ("opus-family1-2.opus", 2, 12037),
        ("opus-family1-3.opus", 3, 12037),
        ("opus-family1-4.opus", 4, 12037),
        ("opus-family1-5.opus", 5, 12037),
        ("opus-family1-6.opus", 6, 12037),
        ("opus-family1-7.opus", 7, 12037),
        ("opus-family1-8.opus", 8, 12037),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/native-opus")
            .join(name);
        let before = std::fs::read(&path).unwrap();
        let (data, info) = analyze_file(
            &path,
            &AnalysisOptions {
                width: 80,
                height: 65,
                fft_size: Some(512),
                ..Default::default()
            },
            None,
            &|| false,
        )
        .unwrap();
        assert_eq!(data.signal().frames, frames);
        assert_eq!(info.sample_rate, 48000);
        assert_eq!(info.channels, channels);
        let analysis = crate::decode::decode_and_analyze(&path).unwrap();
        assert!((analysis.duration_secs - frames as f64 / 48000.0).abs() < 1e-10);
        let calls = std::cell::Cell::new(0);
        assert!(analyze_file(&path, &AnalysisOptions::default(), None, &|| {
            calls.set(calls.get() + 1);
            calls.get() > 5
        })
        .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}

#[test]
fn explicit_alac_surround_spectrograms_use_native_pcm_without_ffmpeg() {
    for (name, channels) in [
        ("layout3-16", 3),
        ("layout4-16", 4),
        ("layout5-16", 5),
        ("surround16-layout", 6),
        ("layout7-16", 7),
        ("layout8-16", 8),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/native-alac")
            .join(format!("{name}.m4a"));
        let before = std::fs::read(&path).unwrap();
        let (data, info) = analyze_file(
            &path,
            &AnalysisOptions {
                width: 80,
                height: 65,
                fft_size: Some(512),
                ..Default::default()
            },
            None,
            &|| false,
        )
        .unwrap();
        assert_eq!(data.signal().frames, 10001);
        assert_eq!(
            (info.sample_rate, info.channels, info.bits),
            (48000, channels, Some(16))
        );
        assert_eq!(std::fs::read(&path).unwrap(), before);
    }
}

#[test]
fn flac_with_a_later_frame_inheriting_streaminfo_depth_renders_all_frames() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("streaminfo-depth.flac");
    let bytes = include_bytes!("../fixtures/flac-integrity/spectrogram-24-streaminfo.flac");
    std::fs::write(&path, bytes).unwrap();

    let (data, info) = analyze_file(&path, &AnalysisOptions::default(), None, &|| false).unwrap();
    assert_eq!(
        (info.sample_rate, info.channels, info.bits),
        (96000, 1, Some(24))
    );
    assert_eq!(data.signal().frames, 1920);

    std::fs::write(&path, &bytes[..bytes.len() - 3]).unwrap();
    assert!(analyze_file(&path, &AnalysisOptions::default(), None, &|| false).is_err());
}
