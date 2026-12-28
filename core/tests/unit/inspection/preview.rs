use super::Worker;
use crate::inspection::{PreviewEvent, Source};
use crate::spectrogram::{Aggregation, AnalysisOptions, Channels, Window};

fn tone(path: &std::path::Path, frames: usize) {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut wav = hound::WavWriter::create(path, spec).unwrap();
    for n in 0..frames {
        let s = ((std::f64::consts::TAU * n as f64 / 32.0).sin() * 9000.0) as i16;
        wav.write_sample(s).unwrap();
        wav.write_sample(s / 2).unwrap();
    }
    wav.finalize().unwrap();
}

fn fast() -> AnalysisOptions {
    AnalysisOptions {
        width: 64,
        height: 1025,
        window: Window::Hann,
        channels: Channels::MeanPower,
        fft_size: Some(2048),
        hop_size: Some(2048),
        aggregation: Aggregation::MeanPower,
        ..Default::default()
    }
}

#[test]
fn the_opening_pass_preview_matches_a_separate_transform() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("tone.wav");
    tone(&path, 44_100 * 3);
    let streamed = std::sync::Mutex::new(Vec::new());
    let sink = |event: PreviewEvent<'_>| {
        let mut streamed = streamed.lock().unwrap();
        match event {
            PreviewEvent::Started(info) => {
                assert_eq!(info.frames, 44_100 * 3);
                streamed.clear();
            }
            PreviewEvent::Columns { first, powers } => {
                assert_eq!(first as usize, streamed.len() / 1025);
                streamed.extend_from_slice(powers);
            }
        }
    };
    let (source, overview, preview) =
        Source::open_with_preview(&path, None, Some((&fast(), &sink)), &|_| {}, &|| false).unwrap();
    let preview = preview.expect("preview built during the opening pass");
    let streamed = streamed.into_inner().unwrap();
    assert_eq!(
        streamed.len(),
        64 * 1025,
        "every column streamed exactly once"
    );
    for (column, powers) in streamed.chunks(1025).enumerate() {
        for (row, &power) in powers.iter().enumerate() {
            assert_eq!(power, preview.power_rows()[row * 64 + column]);
        }
    }
    let separate = source
        .spectrum(0.0, overview.duration, fast(), &|| false)
        .unwrap();
    assert_eq!(preview.dimensions(), separate.dimensions());
    assert_eq!(preview.power_rows(), separate.power_rows());
}

#[test]
fn opening_without_a_preview_builds_none() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("tone.wav");
    tone(&path, 4096);
    let (_, _, preview) = Source::open_with_preview(&path, None, None, &|_| {}, &|| false).unwrap();
    assert!(preview.is_none());
}

#[test]
fn an_abandoned_preview_drops_queued_samples_without_publishing_columns() {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Barrier,
    };

    let started = Barrier::new(2);
    let release = Barrier::new(2);
    let columns = AtomicUsize::new(0);
    let sink = |event: PreviewEvent<'_>| match event {
        PreviewEvent::Started(_) => {
            started.wait();
            release.wait();
        }
        PreviewEvent::Columns { .. } => {
            columns.fetch_add(1, Ordering::Relaxed);
        }
    };
    std::thread::scope(|scope| {
        let worker = Worker::spawn(scope, fast(), &sink);
        worker.start(crate::spectrogram::SignalInfo {
            sample_rate: 44_100,
            channels: 1,
            frames: 44_100,
        });
        started.wait();
        worker.push(&vec![0.0; 44_100]);
        worker.abort();
        release.wait();
    });
    assert_eq!(columns.load(Ordering::Relaxed), 0);
}

#[test]
fn a_zoom_is_rejected_if_the_source_changes_during_its_final_columns() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("short.wav");
    // Fewer frames than half the FFT window, so the first columns are emitted at finalization.
    tone(&path, 512);
    let (source, overview) = Source::open(&path, None, &|| false).unwrap();
    let sent = std::sync::atomic::AtomicBool::new(false);
    let sink = |event: PreviewEvent<'_>| {
        if matches!(event, PreviewEvent::Columns { .. }) {
            std::fs::write(&path, b"replacement").unwrap();
            sent.store(true, std::sync::atomic::Ordering::Relaxed);
        }
    };
    let result =
        source.spectrum_with_preview(0.0, overview.duration(), fast(), Some(&sink), &|| false);
    assert!(sent.load(std::sync::atomic::Ordering::Relaxed));
    assert!(result.is_err());
}

#[test]
fn normal_preview_and_channel_zoom_stream_the_same_columns_as_the_completed_plot() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("normal.wav");
    tone(&path, 44_100 * 5 + 77);
    let options = AnalysisOptions {
        height: 2049,
        fft_size: Some(4096),
        ..fast()
    };
    let chunks = std::sync::Mutex::new(Vec::new());
    let sink = |event: PreviewEvent<'_>| {
        if let PreviewEvent::Columns { first, powers } = event {
            chunks.lock().unwrap().push((first, powers.to_vec()));
        }
    };
    let check = |result: &crate::spectrogram::Spectrogram| {
        let chunks = std::mem::take(&mut *chunks.lock().unwrap());
        assert!(chunks.len() > 1);
        let mut next = 0;
        for (first, powers) in chunks {
            assert_eq!(first, next);
            let (columns, rest) = powers.as_chunks::<2049>();
            assert!(rest.is_empty());
            for column in columns {
                for (i, &v) in column.iter().enumerate() {
                    assert_eq!(v, result.power_rows()[i * 64 + next as usize]);
                }
                next += 1;
            }
        }
        assert_eq!(next, 64);
    };
    let (source, overview, image) =
        Source::open_with_preview(&path, None, Some((&options, &sink)), &|_| {}, &|| false)
            .unwrap();
    let image = image.unwrap();
    check(&image);
    let normal = source
        .spectrum(0.0, overview.duration(), options.clone(), &|| false)
        .unwrap();
    assert_eq!(normal.power_rows(), image.power_rows());
    let zoom = source
        .spectrum_with_preview(
            0.25,
            3.75,
            AnalysisOptions {
                channels: Channels::Single(1),
                window: Window::Hamming,
                ..options
            },
            Some(&sink),
            &|| false,
        )
        .unwrap();
    check(&zoom);
    assert!(source
        .spectrum_with_preview(0.0, 1.0, fast(), Some(&sink), &|| true)
        .is_err());
    assert!(chunks.lock().unwrap().is_empty());
}
