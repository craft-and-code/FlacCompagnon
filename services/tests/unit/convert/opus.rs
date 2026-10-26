use super::*;

/// A full round trip through the real encoder: encode a short stereo
/// tone, then read the file back with `ogg`'s own `PacketReader` and
/// confirm the container shape a real Opus decoder would also check —
/// `OpusHead`/`OpusTags` magic first, then at least one audio packet with
/// a positive granule position. This doesn't decode the Opus audio
/// itself (lossy, so there is no bit-exact ground truth the way FLAC/WAV
/// have) — it verifies the *container* this module hand-builds is the
/// shape RFC 7845 requires, independent of `audiopus`'s own correctness.
#[test]
fn produces_a_well_formed_ogg_opus_stream() {
    let sample_rate = 44_100u32;
    let channels = 2usize;
    let frames = 4000;
    let mut samples = Vec::with_capacity(frames * channels);
    for t in 0..frames {
        let phase = t as f32 / sample_rate as f32;
        let s = (phase * 440.0 * std::f32::consts::TAU).sin() * 0.4;
        samples.push(s);
        samples.push(s);
    }
    let pcm = PcmAudio {
        samples,
        sample_rate,
        channels,
    };
    let dir = tempfile::tempdir().expect("tempdir");
    let dest = dir.path().join("tone.opus");
    encode(&pcm, &dest, 96).expect("encode");

    let file = std::fs::File::open(&dest).expect("reopen");
    let mut reader = ogg::reading::PacketReader::new(file);
    let head = reader
        .read_packet()
        .expect("read head packet")
        .expect("head packet present");
    assert!(head.data.starts_with(b"OpusHead"));
    let tags = reader
        .read_packet()
        .expect("read tags packet")
        .expect("tags packet present");
    assert!(tags.data.starts_with(b"OpusTags"));
    let first_audio = reader
        .read_packet()
        .expect("read first audio packet")
        .expect("audio packet present");
    assert!(!first_audio.data.is_empty());
    assert!(first_audio.absgp_page() > 0);
}

#[test]
fn native_round_trip_keeps_short_and_exact_packet_durations() {
    for frames in [121, 960, 12037, 48000] {
        let pcm = PcmAudio {
            samples: (0..frames)
                .map(|i| (i as f32 * 440.0 * std::f32::consts::TAU / 48000.0).sin() * 0.2)
                .collect(),
            sample_rate: 48000,
            channels: 1,
        };
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("native.opus");
        encode(&pcm, &path, 96).unwrap();
        let decoded = flaccompagnon_core::decode::decode_to_pcm(&path).unwrap();
        assert_eq!(decoded.samples.len(), frames, "source frames {frames}");
    }
}

#[test]
fn overflowing_opus_bitrate_cannot_become_an_internal_maximum_sentinel() {
    let directory = tempfile::tempdir().unwrap();
    let destination = directory.path().join("overflow.opus");
    let pcm = PcmAudio {
        samples: vec![0.0; 960],
        sample_rate: 48000,
        channels: 1,
    };
    assert!(encode(&pcm, &destination, u32::MAX).is_err());
    assert!(!destination.exists());
}

#[test]
fn high_rate_opus_export_does_not_fold_ultrasound_into_the_audible_band() {
    let directory = tempfile::tempdir().unwrap();
    let destination = directory.path().join("ultrasound.opus");
    let pcm = PcmAudio {
        samples: (0..96000)
            .map(|i| (std::f64::consts::TAU * 30000.0 * i as f64 / 96000.0).sin() as f32 * 0.4)
            .collect(),
        sample_rate: 96000,
        channels: 1,
    };
    encode(&pcm, &destination, 128).unwrap();
    let decoded = flaccompagnon_core::decode::decode_to_pcm(&destination).unwrap();
    assert_eq!(decoded.sample_rate, 48000);
    let samples = &decoded.samples[4800..decoded.samples.len() - 4800];
    let mut real = 0.0;
    let mut imaginary = 0.0;
    for (i, value) in samples.iter().enumerate() {
        let angle = std::f64::consts::TAU * 18000.0 * i as f64 / 48000.0;
        real += f64::from(*value) * angle.cos();
        imaginary += f64::from(*value) * angle.sin();
    }
    let amplitude = 2.0 * real.hypot(imaginary) / samples.len() as f64;
    assert!(
        amplitude < 0.004,
        "30 kHz must not become audible 18 kHz; measured amplitude {amplitude}"
    );
}

#[test]
fn resampled_opus_exports_keep_the_exact_ceiling_duration() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("rates.opus");
    for rate in [8000, 11025, 44100, 88200, 96000, 192000, 352800, 384000] {
        for frames in [1usize, 121, 4097] {
            let pcm = PcmAudio {
                samples: (0..frames).flat_map(|_| [0.1, -0.1]).collect(),
                sample_rate: rate,
                channels: 2,
            };
            encode(&pcm, &path, 96).unwrap();
            let decoded = flaccompagnon_core::decode::decode_to_pcm(&path).unwrap();
            let expected = (frames as u64 * 48000).div_ceil(u64::from(rate));
            assert_eq!(decoded.channels, 2);
            assert_eq!(decoded.sample_rate, 48000);
            assert_eq!(
                decoded.samples.len() as u64,
                expected * 2,
                "{rate} Hz, {frames} frames"
            );
        }
    }
}

#[test]
fn resampled_stereo_opus_keeps_audible_channels_on_uncommon_clocks() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("stereo.opus");
    for rate in [44100, 44101, 48000, 95999, 96000, 192000, 192001, 384000] {
        let frames = rate / 2;
        let pcm = PcmAudio {
            samples: (0..frames)
                .flat_map(|i| {
                    [1000.0, 2700.0].map(|frequency| {
                        (std::f64::consts::TAU * frequency * f64::from(i) / f64::from(rate)).sin()
                            as f32
                            * 0.3
                    })
                })
                .collect(),
            sample_rate: rate,
            channels: 2,
        };
        encode(&pcm, &path, 160).unwrap();
        let decoded = flaccompagnon_core::decode::decode_to_pcm(&path).unwrap();
        assert_eq!(decoded.channels, 2);
        assert_eq!(
            decoded.samples.len() as u64,
            (u64::from(frames) * 48000).div_ceil(u64::from(rate)) * 2
        );
        let frame_count = decoded.samples.len() / 2;
        for channel in 0..2 {
            for (tone_channel, frequency) in [1000.0, 2700.0].into_iter().enumerate() {
                let mut re = 0.0;
                let mut im = 0.0;
                for i in 4800..frame_count - 4800 {
                    let phase = std::f64::consts::TAU * frequency * i as f64 / 48000.0;
                    let x = f64::from(decoded.samples[2 * i + channel]);
                    re += x * phase.cos();
                    im += x * phase.sin();
                }
                let level = 2.0 * re.hypot(im) / (frame_count - 9600) as f64;
                if channel == tone_channel {
                    assert!(
                        (level - 0.3).abs() < 0.03,
                        "{rate}, {channel}, {frequency}: {level}"
                    );
                } else {
                    assert!(
                        level < 0.02,
                        "crosstalk {rate}, {channel}, {frequency}: {level}"
                    );
                }
            }
        }
    }
}
