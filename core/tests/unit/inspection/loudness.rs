use super::*;

fn source(path: &std::path::Path, seconds: u32, channels: u16, silent: bool) -> Source {
    let rate = 8_000;
    let mut wav = hound::WavWriter::create(
        path,
        hound::WavSpec {
            channels,
            sample_rate: rate,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for frame in 0..rate * seconds {
        let amplitude = if silent {
            0.0
        } else if frame < 3 * rate {
            4096.0
        } else {
            16384.0
        };
        let sample = (amplitude * (std::f64::consts::TAU * f64::from(frame) / 8.0).sin()).round();
        for _ in 0..channels {
            wav.write_sample(sample as i16).unwrap();
        }
    }
    wav.finalize().unwrap();
    Source::open(path, None, &|| false).unwrap().0
}

#[test]
fn curves_use_complete_source_windows_and_track_an_amplitude_step() {
    let tmp = tempfile::tempdir().unwrap();
    let mut input = source(&tmp.path().join("step.wav"), 7, 1, false);
    let points = input.loudness(&|| false).unwrap();
    assert_eq!(points[0].time, 0.4);
    assert!(points
        .iter()
        .filter(|p| p.time < 3.0)
        .all(|p| p.short_term.is_none()));
    assert_eq!(
        points.iter().find(|p| p.short_term.is_some()).unwrap().time,
        3.0
    );
    let at = |time| points.iter().find(|p| p.time == time).unwrap();
    // Four times the amplitude at the same frequency raises both complete windows by 20 log10(4).
    let expected = 20.0 * 4_f32.log10();
    for (quiet, loud) in [
        (at(2.0).momentary, at(7.0).momentary),
        (at(3.0).short_term, at(7.0).short_term),
    ] {
        assert!((loud.unwrap() - quiet.unwrap() - expected).abs() < 0.01);
    }
    assert!(at(3.5).momentary.unwrap() > at(3.5).short_term.unwrap());
    assert!(input.loudness(&|| true).is_err());
    input.pcm = None;
    assert_eq!(input.loudness(&|| false).unwrap(), points);
    std::fs::write(&input.path, b"changed").unwrap();
    assert!(input.loudness(&|| false).is_err());
}

#[test]
fn short_silent_and_unsupported_sources_have_no_fabricated_readings() {
    let tmp = tempfile::tempdir().unwrap();
    let check = |file, seconds, channels, silent| {
        source(&tmp.path().join(file), seconds, channels, silent)
            .loudness(&|| false)
            .unwrap()
    };
    let short = check("short.wav", 1, 1, false);
    assert!(short
        .iter()
        .all(|p| p.momentary.is_some() && p.short_term.is_none()));
    assert!(check("silence.wav", 4, 2, true).is_empty());
    assert!(check("multichannel.wav", 4, 4, false).is_empty());
}

#[cfg(unix)]
#[test]
fn an_open_loudness_view_rejects_changed_audio_with_the_same_size_and_mtime() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("same-clock.wav");
    let mut input = source(&path, 4, 1, false);
    let before = path.metadata().unwrap();
    let mut bytes = std::fs::read(&path).unwrap();
    *bytes.last_mut().unwrap() ^= 0x40;
    std::fs::write(&path, bytes).unwrap();
    std::fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_times(std::fs::FileTimes::new().set_modified(before.modified().unwrap()))
        .unwrap();
    let after = path.metadata().unwrap();
    assert!(crate::hash::same_file_and_mtime(&before, &after));
    assert!(input.loudness(&|| false).is_err());
    input.pcm = None;
    assert!(input.loudness(&|| false).is_err());
}

#[cfg(unix)]
#[test]
fn an_open_loudness_view_reuses_unchanged_audio_after_a_metadata_update() {
    use std::os::unix::fs::PermissionsExt;

    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("same-bytes.wav");
    let input = source(&path, 4, 1, false);
    let expected = input.loudness(&|| false).unwrap();
    let meta = path.metadata().unwrap();
    let mode = meta.permissions().mode() ^ 0o100;
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
    assert!(!crate::hash::same_source(&meta, &path.metadata().unwrap()));
    assert_eq!(input.loudness(&|| false).unwrap(), expected);
}
