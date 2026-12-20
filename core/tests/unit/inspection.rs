use super::*;
use crate::spectrogram::{Channels, Window};

#[test]
fn inspection_preserves_peak_offsets_waveform_lanes_and_fft_calibration_after_zoom() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("signal.wav");
    let mut wav = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 2,
            sample_rate: 48000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for n in 0..8192 {
        let s = ((std::f64::consts::TAU * n as f64 / 16.0).sin() * 16384.0).round() as i16;
        wav.write_sample(s).unwrap();
        wav.write_sample(if (128..131).contains(&n) { i16::MAX } else { 0 })
            .unwrap();
    }
    wav.finalize().unwrap();
    let (mut source, overview) = Source::open(&path, None, &|| false).unwrap();
    assert_eq!(overview.peaks.count, 1);
    assert_eq!(overview.peaks.channel, 2);
    assert_eq!(overview.peaks.clips[0].start, 128.0 / 48000.0);
    assert!((overview.peaks.time * 48000. - 129.).abs() < 2.);
    let start = 4096.0 / 48000.0;
    for cached in [true, false] {
        if !cached {
            source.pcm = None
        }
        let opts = AnalysisOptions {
            width: 24,
            height: 513,
            window: Window::Hamming,
            channels: Channels::Single(0),
            fft_size: Some(1024),
            ..Default::default()
        };
        let result = source
            .spectrum(start, overview.duration, opts, &|| false)
            .unwrap();
        assert!((result.level_db(12, 64).unwrap() - 20.0 * 0.5f64.log10()).abs() < 0.001);
        let lanes = source
            .waveform(start, overview.duration, None, true, &|| false)
            .unwrap();
        let data = serde_json::to_value(lanes).unwrap();
        assert_eq!(data[0]["max"][2], 0.5);
        assert_eq!(data[1]["max"][2], 0.0);
    }
    assert!(source.waveform(1.0, 0.0, None, true, &|| false).is_err());
    assert!(source
        .waveform(0.0, 0.01, Some(2), false, &|| false)
        .is_err());
    std::fs::write(&path, b"broken").unwrap();
    assert!(source.waveform(0.0, 0.01, None, false, &|| false).is_err());
    assert!(Source::open(&path, None, &|| false).is_err());
}

#[test]
fn revisiting_an_inspected_file_reuses_its_overview_only_while_the_source_matches() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("signal.wav");
    let mut wav = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 1,
            sample_rate: 48000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for _ in 0..1024 {
        wav.write_sample(2048_i16).unwrap();
    }
    wav.finalize().unwrap();

    let (source, overview) = Source::open(&path, None, &|| false).unwrap();
    let recent = source.without_samples();
    assert!(recent.pcm.is_none());
    recent.verify_current(&|| false).unwrap();
    assert!(recent.verify_current(&|| true).is_err());
    let lanes = recent
        .waveform(0.0, overview.duration, None, false, &|| false)
        .unwrap();
    assert_eq!(serde_json::to_value(lanes).unwrap()[0]["max"][0], 0.0625);

    std::fs::write(&path, b"replacement").unwrap();
    assert!(recent.verify_current(&|| false).is_err());
}
