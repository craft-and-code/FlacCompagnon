use super::*;

/// A reduced search, for checks on plumbing rather than on the verdict.
///
/// Sixteen alignments are too few to describe a background, so this search
/// scores but never detects anything. Verdicts are tested with a full sweep,
/// here and in `core/tests/transcoding.rs`.
fn params_fast() -> AacParams {
    AacParams {
        frames: 8,
        scalefactors: 8,
        alignments: 16,
        ..AacParams::default()
    }
}

/// Deterministic broadband noise.
///
/// An xorshift32 sequence, not `sin(i·e)`. That was the first attempt and
/// it was a trap: sampling a sine at an irrational rate *looks* random in
/// the time domain but is a single tone in the frequency domain, with a
/// peak-to-median spectral ratio around 10 000 against a real 3. Nearly
/// every scalefactor band of such a signal sits at -120 dB, where the
/// band's largest coefficient itself rounds to zero — which reads as a
/// perfect lattice fit and scored 0.16 against a 0.0125 threshold. Real
/// music never does this: measured across ordinary content, white noise,
/// a -60 dB passage and a 16 kHz-lowpassed signal, not one band out of
/// 384 fell into that regime.
fn noise(n: usize) -> Vec<f64> {
    let mut state: u32 = 0x2545_F491;
    (0..n)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            (state as f64 / u32::MAX as f64) * 0.8 - 0.4
        })
        .collect()
}

#[test]
fn untabulated_sample_rates_are_refused() {
    let ch = vec![noise(10 * LONG_LEN)];
    for rate in [96_000u32, 88_200, 22_050, 0] {
        assert!(
            detect(&ch, rate, &params_fast(), &|| false).is_none(),
            "rate {rate} should have no tabulated bands"
        );
    }
}

#[test]
fn files_too_short_to_yield_a_frame_are_refused_without_panicking() {
    for n in [0usize, 1, LONG_LEN, 2 * LONG_LEN] {
        let ch = vec![noise(n)];
        assert!(
            detect(&ch, 44_100, &params_fast(), &|| false).is_none(),
            "n={n} should be too short"
        );
    }
    // No channels at all.
    assert!(detect(&[], 44_100, &params_fast(), &|| false).is_none());
}

#[test]
fn cancellation_stops_the_sweep() {
    let ch = vec![noise(10 * LONG_LEN)];
    assert!(detect(&ch, 44_100, &params_fast(), &|| true).is_none());
}

/// Genuine, lattice-free audio must not produce a peak. This is the
/// false-positive direction, and it is the one that matters most: calling a
/// real lossless file a fake is the error a user cannot forgive.
#[test]
fn lattice_free_audio_is_not_flagged() {
    let ch = vec![noise(10 * LONG_LEN)];
    let params = AacParams {
        alignments: LONG_LEN,
        ..params_fast()
    };
    let e = detect(&ch, 44_100, &params, &|| false).expect("should run");
    assert!((0.0..=1.0).contains(&e.likelihood), "{}", e.likelihood);
    // A margin, not just the verdict: a contrast creeping up towards the
    // threshold is the early warning that something has drifted.
    assert!(!e.detected && e.contrast < 0.8 * MIN_CONTRAST, "{e:?}");
}

/// Stereo must be accepted and must not depend on channel order for its
/// verdict: swapping L and R swaps the mid/side pair's sign, which the
/// magnitude-based measurement cannot see.
#[test]
fn stereo_is_accepted_and_channel_order_does_not_change_the_verdict() {
    let l = noise(10 * LONG_LEN);
    let r: Vec<f64> = noise(10 * LONG_LEN).iter().map(|v| v * 0.7).collect();
    let p = params_fast();
    let a = detect(&[l.clone(), r.clone()], 44_100, &p, &|| false).expect("lr");
    let b = detect(&[r, l], 44_100, &p, &|| false).expect("rl");
    assert_eq!(a.detected, b.detected);
    assert!(
        (a.likelihood - b.likelihood).abs() < 1e-12,
        "{a:?} vs {b:?}"
    );
}

/// Digital silence has no lattice and no energy. It must come back clean
/// rather than dividing by zero or reporting certainty.
#[test]
fn silence_is_not_flagged() {
    let ch = vec![vec![0.0; 10 * LONG_LEN]];
    let e = detect(&ch, 44_100, &params_fast(), &|| false).expect("should run");
    assert_eq!(e.likelihood, 0.0);
    assert!(!e.detected);
}
