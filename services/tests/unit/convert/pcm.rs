use super::*;

#[test]
fn f32_to_ints_clamps_at_the_target_bit_depth() {
    let samples = [-2.0f32, -1.0, 0.0, 0.5, 1.0, 2.0];
    let got = f32_to_ints(&samples, 16);
    assert_eq!(got, vec![-32768, -32768, 0, 16384, 32767, 32767]);
}

/// Halving the rate must halve the frame count (not the sample count —
/// that stays interleaved by `channels`), and the resampled frames must
/// still be interleaved in the same channel order. A resampler that
/// treated the buffer as mono would pass a frame-count check and still
/// scramble left and right, which is why this asserts on values too.
#[test]
fn halving_the_rate_halves_the_frames_and_keeps_the_channels_apart() {
    // Two channels held at distinct constant values: any interpolation
    // between them stays at that value, so a channel swap is visible.
    let channels = 2;
    let samples: Vec<f32> = (0..48000).flat_map(|_| [1.0f32, -1.0]).collect();
    let got = resample_pcm(&samples, channels, 48_000, 24_000).unwrap();
    assert_eq!(got.len(), 24000 * channels);
    // Zero padding at source edges belongs to the shared filter's boundary policy.
    for frame in got[512..got.len() - 512].chunks(channels) {
        assert!((frame[0] - 1.0).abs() < 0.00001);
        assert!((frame[1] + 1.0).abs() < 0.00001);
    }
}

#[test]
fn an_unchanged_rate_is_returned_verbatim() {
    let samples = vec![0.25f32, -0.25, 0.5, -0.5];
    assert_eq!(resample_pcm(&samples, 2, 44_100, 44_100).unwrap(), samples);
}

/// Invalid layouts are refused explicitly, rather than silently reinterpreted.
#[test]
fn empty_input_and_invalid_layouts_never_panic_or_guess_frames() {
    assert!(resample_pcm(&[], 2, 44_100, 48_000).unwrap().is_empty());
    assert!(resample_pcm(&[0.1, 0.2], 0, 44_100, 48_000).is_err());
    assert!(resample_pcm(&[0.1, 0.2, 0.3], 2, 44_100, 48_000).is_err());
    assert!(resample_pcm(&[f32::NAN], 1, 44_100, 48_000).is_err());
}

#[test]
fn resampling_refuses_output_that_exceeds_the_encoder_pcm_range() {
    let samples = vec![f32::MAX; 4096];
    assert!(resample_pcm(&samples, 1, 48_000, 96_000).is_err());
}
