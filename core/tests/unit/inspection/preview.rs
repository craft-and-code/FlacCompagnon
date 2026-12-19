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
