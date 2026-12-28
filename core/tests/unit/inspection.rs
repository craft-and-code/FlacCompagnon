use super::*;
use crate::spectrogram::{Aggregation, Channels, Window};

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
        for fft in [256, 512, 1024] {
            let opts = AnalysisOptions {
                width: 24,
                height: (fft / 2 + 1) as u32,
                window: Window::Hamming,
                channels: Channels::Single(0),
                fft_size: Some(fft),
                hop_size: Some(fft / 2),
                aggregation: Aggregation::MeanPower,
                ..Default::default()
            };
            let result = source
                .spectrum(start, overview.duration, opts, &|| false)
                .unwrap();
            assert_eq!(result.fft_size(), fft);
            assert_eq!(result.hop_size(), fft / 2);
            // The input completes one 3 kHz cycle every 16 samples.
            let rows = 0..result.dimensions().1;
            let (peak_bin, level) = rows
                .map(|bin| (bin, result.level_db(12, bin).unwrap()))
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .unwrap();
            let peak_hz = f64::from(peak_bin) * f64::from(result.signal().sample_rate) / fft as f64;
            assert_eq!(peak_hz, 3000.0, "FFT {fft}");
            assert!((level - 20.0 * 0.5f64.log10()).abs() < 0.001, "FFT {fft}");
        }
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
fn opening_reports_hashing_then_rising_decode_progress_then_measuring() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("tone.wav");
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 8000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut wav = hound::WavWriter::create(&path, spec).unwrap();
    for n in 0..40_000 {
        wav.write_sample(((n % 64) * 256) as i16).unwrap();
    }
    wav.finalize().unwrap();
    let stages = std::sync::Mutex::new(Vec::new());
    let record = |stage: OpenStage| stages.lock().unwrap().push(stage);
    Source::open_with_preview(&path, None, None, &record, &|| false).unwrap();
    let stages = stages.into_inner().unwrap();
    let size = std::fs::metadata(&path).unwrap().len();
    // Hashing counts file bytes. A separate pass counts samples before measured decoding.
    assert_eq!(
        stages.first(),
        Some(&OpenStage::Hashing {
            done: 0,
            total: size
        })
    );
    let hashed = stages
        .iter()
        .rposition(|s| matches!(s, OpenStage::Hashing { .. }))
        .unwrap();
    assert_eq!(
        stages.get(hashed),
        Some(&OpenStage::Hashing {
            done: size,
            total: size
        })
    );
    assert_eq!(stages.get(hashed + 1), Some(&OpenStage::Counting));
    assert_eq!(
        stages.get(hashed + 2),
        Some(&OpenStage::Decoding {
            done: 0,
            total: 40_000
        })
    );
    assert_eq!(stages.last(), Some(&OpenStage::Measuring));
    let done: Vec<u64> = stages
        .iter()
        .filter_map(|s| match s {
            OpenStage::Decoding { done, total } => {
                assert_eq!(*total, 40_000);
                Some(*done)
            }
            _ => None,
        })
        .collect();
    assert!(done.len() > 2, "decoding should report along the way");
    assert!(done.windows(2).all(|w| w[0] < w[1]));
    assert!(done.iter().all(|&d| d <= 40_000));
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
    assert!(source.verify_current(&|| false).is_err());
    assert!(recent.verify_current(&|| false).is_err());
}

#[test]
#[cfg(unix)]
fn a_symbolic_link_to_the_original_file_is_not_its_verified_path() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("track.wav");
    let link = dir.path().join("link.wav");
    std::fs::write(&path, b"audio").unwrap();
    let stamp = path.metadata().unwrap();
    std::os::unix::fs::symlink(&path, &link).unwrap();
    assert!(super::revision::unchanged(&path, &stamp, &|| false).is_ok());
    assert!(super::revision::unchanged(&link, &stamp, &|| false).is_err());
}

#[test]
fn waveform_level_weights_each_sample_equally_across_uneven_buckets() {
    // One two-frame bucket and 2047 single-frame buckets. Moving the impulse
    // between them must leave the level identical, including the silent channel.
    for pulse in [0, 2048] {
        let mut envelope = envelope::Envelope::new(2049);
        for n in 0..2049 {
            envelope.push(n, &[if n == pulse { 1.0 } else { 0.0 }, 0.0]);
        }
        envelope.finish();
        let data = serde_json::to_value(envelope).unwrap();
        assert_eq!(data["mean_square"], 1.0 / (2049.0 * 2.0));
    }
}
