use super::*;

/// Cancellation is checked before the first packet is decoded, so an
/// already-cancelled batch never reads or writes anything at all — and
/// in particular never creates `dest`, which is what [`undo_batch`]
/// would otherwise have to clean up.
#[test]
fn an_already_cancelled_convert_writes_nothing() {
    for name in ["in.wav", "in.dsf", "in.dff"] {
        let dir = tempfile::tempdir().expect("tempdir");
        let src = dir.path().join(name);
        let dest = dir.path().join("out/track.flac");
        // Contents don't matter: cancellation is checked before any decode.
        std::fs::write(&src, b"not really a wav").expect("write");

        let settings = ConvertSettings {
            format: ConvertFormat::Flac,
            bitrate_kbps: None,
            flac_effort: FlacEffort::default(),
            preserve_modtime: false,
        };
        let err = convert_file(&src, &dest, &settings, &|| true).expect_err("cancelled");
        assert!(matches!(err, ConvertError::Cancelled(_)), "{err:?}");
        assert!(!dest.exists());
    }
}

/// DSD is rejected on the extension alone, before any decode — so this
/// stays a named error rather than whatever Symphonia would have said
/// about a container it can't open.
#[test]
fn dsd_is_rejected_without_decoding() {
    let dir = tempfile::tempdir().expect("tempdir");
    let src = dir.path().join("in.dsf");
    let dest = dir.path().join("out.flac");
    std::fs::write(&src, b"DSD ").expect("write");

    let settings = ConvertSettings {
        format: ConvertFormat::Flac,
        bitrate_kbps: None,
        flac_effort: FlacEffort::default(),
        preserve_modtime: false,
    };
    let err = convert_file(&src, &dest, &settings, &|| false).expect_err("unsupported");
    assert!(matches!(err, ConvertError::Unsupported(_, _)), "{err:?}");
    assert!(!dest.exists());
}

#[test]
fn converting_a_file_onto_itself_cannot_destroy_the_source() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("source.wav");
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&source, spec).unwrap();
    for sample in [0i16, 100, -100, 0] {
        writer.write_sample(sample).unwrap();
    }
    writer.finalize().unwrap();
    let original = std::fs::read(&source).unwrap();
    let settings = ConvertSettings {
        format: ConvertFormat::Wav,
        bitrate_kbps: None,
        flac_effort: FlacEffort::default(),
        preserve_modtime: false,
    };
    assert!(convert_file(&source, &source, &settings, &|| false).is_err());
    assert_eq!(std::fs::read(&source).unwrap(), original);
}

#[test]
fn a_misnamed_dsd_source_cannot_bypass_the_conversion_refusal() {
    for source in ["tone.dsf", "stereo128.dff"] {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("source.flac");
        let dest = dir.path().join("out/converted.wav");
        let original = std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../core/tests/fixtures/native-dsd")
                .join(source),
        )
        .unwrap();
        std::fs::write(&src, &original).unwrap();
        let settings = ConvertSettings {
            format: ConvertFormat::Wav,
            bitrate_kbps: None,
            flac_effort: FlacEffort::default(),
            preserve_modtime: false,
        };
        let outcome = convert_file(&src, &dest, &settings, &|| false);
        assert!(
            matches!(outcome, Err(ConvertError::Unsupported(_, _))),
            "{source}: {outcome:?}"
        );
        assert!(!dest.exists());
        assert_eq!(std::fs::read(&src).unwrap(), original);
    }
}

#[test]
fn tagged_opus_export_keeps_stereo_duration_and_cancellation_discards_staging() {
    let folder = tempfile::tempdir().unwrap();
    let source = folder.path().join("tagged.wav");
    let mut wave = hound::WavWriter::create(
        &source,
        hound::WavSpec {
            channels: 2,
            sample_rate: 44100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for frame in 0..44100 {
        wave.write_sample(
            ((frame as f64 * 1000.0 * std::f64::consts::TAU / 44100.0).sin() * 6000.0) as i16,
        )
        .unwrap();
        wave.write_sample(
            ((frame as f64 * 2700.0 * std::f64::consts::TAU / 44100.0).sin() * 6000.0) as i16,
        )
        .unwrap();
    }
    wave.finalize().unwrap();
    crate::tags::write_tags(
        &source,
        &crate::tags::TagEdits {
            title: crate::tags::FieldEdit::Set("Native export fixture".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let original = std::fs::read(&source).unwrap();
    let settings = ConvertSettings {
        format: ConvertFormat::Opus,
        bitrate_kbps: Some(96),
        flac_effort: FlacEffort::default(),
        preserve_modtime: false,
    };
    let destination = folder.path().join("complete.opus");
    let result = convert_file(&source, &destination, &settings, &|| false).unwrap();
    assert!(result.tag_warning.is_none(), "{:?}", result.tag_warning);
    let decoded = decode::decode_to_pcm(&destination).unwrap();
    assert_eq!(decoded.sample_rate, 48000);
    assert_eq!(decoded.channels, 2);
    assert_eq!(decoded.samples.len(), 48000 * 2);
    assert_eq!(
        crate::tags::read_tags(&destination)
            .unwrap()
            .title
            .as_deref(),
        Some("Native export fixture")
    );
    let cancelled = folder.path().join("cancelled.opus");
    // Staging exists only after the complete source decode. Retire at that point.
    let result = convert_file(&source, &cancelled, &settings, &|| {
        std::fs::read_dir(folder.path()).unwrap().count() > 2
    });
    assert!(matches!(result, Err(ConvertError::Cancelled(_))));
    assert!(!cancelled.exists());
    assert_eq!(std::fs::read(&source).unwrap(), original);
    assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 2);
}

/// Mono MP3 exports once came out half as long, twice as fast and an octave
/// too high, because the samples were handed to LAME as left/right pairs.
/// The odd frame count matters: it cannot be split into such pairs at all.
#[test]
fn a_mono_file_does_not_convert_to_half_its_length_an_octave_too_high() {
    const TONE_HZ: f64 = 1000.0;
    const LEVEL: f64 = 0.3;
    let folder = tempfile::tempdir().unwrap();
    for source_rate in [44_100u32, 96_000] {
        for channels in [1u16, 2] {
            let source = folder.path().join(format!("{source_rate}-{channels}.wav"));
            let mut wave = hound::WavWriter::create(
                &source,
                hound::WavSpec {
                    channels,
                    sample_rate: source_rate,
                    bits_per_sample: 16,
                    sample_format: hound::SampleFormat::Int,
                },
            )
            .unwrap();
            let source_frames = 4 * source_rate + 1;
            for frame in 0..source_frames {
                let phase =
                    std::f64::consts::TAU * TONE_HZ * f64::from(frame) / f64::from(source_rate);
                for _ in 0..channels {
                    wave.write_sample((phase.sin() * LEVEL * 32_767.0) as i16)
                        .unwrap();
                }
            }
            wave.finalize().unwrap();

            for format in [ConvertFormat::Mp3, ConvertFormat::Opus] {
                let case = format!("{format:?}, {source_rate} Hz, {channels} channel(s)");
                let destination = source.with_extension(format.extension());
                let settings = ConvertSettings {
                    format,
                    bitrate_kbps: Some(192),
                    flac_effort: FlacEffort::default(),
                    preserve_modtime: false,
                };
                convert_file(&source, &destination, &settings, &|| false).unwrap();
                let decoded = decode::decode_to_pcm(&destination).unwrap();
                assert_eq!(decoded.channels, usize::from(channels), "{case}");

                let rate = f64::from(decoded.sample_rate);
                let left: Vec<f64> = decoded
                    .samples
                    .iter()
                    .step_by(decoded.channels)
                    .map(|&sample| f64::from(sample))
                    .collect();
                // MP3 may add encoder delay and frame padding: under four
                // 1152-sample frames, about 0.1 s.
                let seconds = left.len() as f64 / rate;
                assert!((seconds - 4.0).abs() < 0.1, "{case}: {seconds} s");

                // Skip the codec's ramps at both ends, then count rising zero
                // crossings (pitch) and compare RMS with a sine's (level).
                let edge = decoded.sample_rate as usize / 2;
                let steady = &left[edge..left.len() - edge];
                let rises = steady
                    .windows(2)
                    .filter(|pair| pair[0] < 0.0 && pair[1] >= 0.0)
                    .count();
                let pitch = rises as f64 * rate / steady.len() as f64;
                assert!((pitch - TONE_HZ).abs() < 2.0, "{case}: {pitch} Hz");
                let power = steady.iter().map(|s| s * s).sum::<f64>() / steady.len() as f64;
                let level = (2.0 * power).sqrt();
                assert!((level - LEVEL).abs() < 0.01, "{case}: level {level}");
            }
        }
    }
}
