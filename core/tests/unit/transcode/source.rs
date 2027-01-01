use super::*;
use crate::transcode::{search, search_source, AacParams, Mp3Params};

#[test]
fn widening_before_stereo_mixing_preserves_the_small_channel() {
    // At 1, adding a 2^-24 step in f32 rounds back to 1.
    let tiny = 2f32.powi(-24);
    let pcm = [1., tiny, -1., -tiny, 0.25, 0.75];
    let view = Source::interleaved(&pcm, 2).unwrap();
    let delta = f64::from(tiny);
    for scale in [0.5, 1.] {
        let mid: Vec<_> = view.window(Signal::Mid(scale), 0..3).unwrap().collect();
        let side: Vec<_> = view.window(Signal::Side(scale), 0..3).unwrap().collect();
        assert_eq!(mid, [(1. + delta) * scale, (-1. - delta) * scale, scale]);
        assert_eq!(
            side,
            [(1. - delta) * scale, (-1. + delta) * scale, -0.5 * scale]
        );
    }
}

#[test]
fn incomplete_frames_and_extra_channels_do_not_enter_the_sweep() {
    let pcm = [1., 2., 9., 3., 4., 8., 7.];
    assert!(Source::interleaved(&pcm, 0).is_none());
    assert!(Source::interleaved(&pcm[..1], 2).is_none());
    let view = Source::interleaved(&pcm, 3).unwrap();
    assert_eq!(view.len(), 2);
    assert_eq!(
        view.window(Signal::Mid(1.), 0..2)
            .unwrap()
            .collect::<Vec<_>>(),
        [3., 7.]
    );
    assert!(view.window(Signal::Left, 1..3).is_none());
    assert!(view.window(Signal::Left, 0..usize::MAX).is_none());
    let uneven = [vec![1., 2., 3.], vec![4., 5.]];
    let view = Source::new(&uneven).unwrap();
    assert_eq!(view.len(), 2);
    assert!(view.window(Signal::Mid(1.), 1..3).is_none());
}

#[test]
fn packed_and_planar_pcm_give_identical_scores_and_offsets() {
    let aac = AacParams {
        frames: 3,
        alignments: 13,
        ..Default::default()
    };
    let mp3 = Mp3Params {
        frames: 3,
        alignments: 17,
        ..Default::default()
    };
    for channels in [1, 2, 6] {
        let pcm: Vec<f32> = (0..channels * 12_345)
            .map(|i| ((i * 73 % 4093) as f32 - 2000.0) / 2048.0)
            .collect();
        let planar: Vec<Vec<f64>> = (0..channels)
            .map(|c| {
                pcm.iter()
                    .skip(c)
                    .step_by(channels)
                    .copied()
                    .map(f64::from)
                    .collect()
            })
            .collect();
        let expected = search(&planar, 48_000, Some(24), &aac, &mp3, &|| false).unwrap();
        let actual = search_source(
            Source::interleaved(&pcm, channels),
            48_000,
            Some(24),
            &aac,
            &mp3,
            &|| false,
        )
        .unwrap();
        assert!(expected.aac.is_some() && expected.mp3.is_some());
        assert_eq!(actual, expected);
        if channels <= 2 {
            // The float-only case above includes values over full scale.
            // Back off one bit so both integer widths represent every sample exactly.
            let limited: Vec<_> = pcm.iter().map(|&x| x * 0.5).collect();
            for bits in [16u32, 24] {
                let expected = search_source(
                    Source::interleaved(&limited, channels),
                    48_000,
                    Some(bits),
                    &aac,
                    &mp3,
                    &|| false,
                )
                .unwrap();
                let mut packed = crate::transcode::PackedPcm::new(12_345, channels, bits).unwrap();
                let mut packet = Vec::new();
                for &sample in &limited {
                    let signed = (sample * (1 << (bits - 1)) as f32) as i32;
                    packet.extend_from_slice(&signed.to_le_bytes()[..(bits / 8) as usize]);
                }
                packed.append(&packet).unwrap();
                let actual = search_source(
                    Some(Source::Flac(&packed)),
                    48_000,
                    Some(bits),
                    &aac,
                    &mp3,
                    &|| false,
                )
                .unwrap();
                assert_eq!(actual, expected);
            }
        }
    }
}

#[test]
fn flac_search_windows_preserve_the_signed_low_bits_and_mono_channels() {
    use crate::transcode::PackedPcm;
    for bits in [8u32, 12, 16, 20, 24] {
        let scale = 1i32 << (bits - 1);
        let width = bits.div_ceil(8) as usize;
        let integers = [-scale, scale - 1, -1, 1, 0, scale / 2];
        for channels in [1, 2] {
            let frames = integers.len() / channels;
            let mut pcm = PackedPcm::new(frames as u64, channels, bits).unwrap();
            let mut packet = Vec::new();
            for sample in integers {
                packet.extend_from_slice(&sample.to_le_bytes()[..width]);
            }
            pcm.append(&packet).unwrap();
            let source = Source::Flac(&pcm);
            assert_eq!(source.stereo(), channels == 2);
            assert_eq!(source.len(), frames);
            for (index, frame) in integers.chunks_exact(channels).enumerate() {
                let left = f64::from(frame[0]) / f64::from(scale);
                let right = f64::from(frame[channels - 1]) / f64::from(scale);
                for (signal, expected) in [
                    (Signal::Left, left),
                    (Signal::Right, right),
                    (Signal::Mid(0.5), (left + right) * 0.5),
                    (Signal::Side(1.), left - right),
                ] {
                    let actual: Vec<_> = source.window(signal, index..index + 1).unwrap().collect();
                    assert_eq!(actual, [expected]);
                }
            }
            assert!(source.window(Signal::Left, 0..usize::MAX).is_none());
            assert!(source.window(Signal::Right, 0..frames + 1).is_none());
        }
    }
}
