use super::*;
use std::f64::consts::TAU;

// Synthesize one sinusoid per band below the original Nyquist limit.
// Evaluating the same Fourier series on a grid twice as dense gives
// exact 2:1 interpolation. Loud bass masks the local MDCT crossing.
fn doubled(peak_db: f64) -> Vec<f32> {
    (0..WINDOW)
        .map(|i| {
            let t = TAU * i as f64 / WINDOW as f64;
            let mut x = 0.4 * (3.0 * t).sin();
            for band in 0..64 {
                let db = if band == 52 { peak_db } else { 0.0 };
                x += 2e-5 * 10_f64.powf(db / 20.) * (f64::from(8 * band + 4) * t).cos();
            }
            x as f32
        })
        .collect()
}

#[test]
fn same_filter_with_a_stronger_harmonic_survives_gain_polarity_and_channel_order() {
    // Relative to the nine-band mean these peaks stand 14.2 and 17.8 dB
    // above their shoulders. Only the first passes independently.
    let anchor = doubled(16.0);
    let prominent = doubled(20.0);
    for (x, expected) in [(&anchor, true), (&prominent, false)] {
        let mut mono = analyzer(1);
        push(&mut mono, 8, |i| x[i]);
        assert_eq!(flagged(mono), expected);
    }
    for reverse in [false, true] {
        let mut meter = analyzer(3);
        for n in 0..8 * PERIOD {
            let i = n % WINDOW;
            let mut frame = [anchor[i], 0.0, -0.25 * prominent[i]];
            if reverse {
                frame.reverse();
            }
            meter.push_frame(&frame, None);
        }
        assert!(flagged(meter));
    }
}

// Closed-form linear power steps isolate the exact window counts and
// reference bounds without spectral leakage from a time-domain fixture.
fn step(at: usize, peak: f64) -> edge::Power {
    let mut p = [1.0; edge::BANDS];
    p[at..].fill(1e-10);
    p[52] = 10f64.powf(peak / 10.);
    p
}

fn result(trials: &[(edge::Power, usize)]) -> Evidence {
    let channels = trials.iter().map(|&(power, votes)| {
        let mut frames = vec![power; votes];
        frames.resize(10, [1e-10; edge::BANDS]);
        frames
    });
    resolve(channels)
}

fn resolve(channels: impl IntoIterator<Item = Vec<edge::Power>>) -> Evidence {
    let mut evidence = Evidence::default();
    let mut profiles = Vec::new();
    for powers in channels {
        let channel = Channel {
            powers,
            ..Channel::default()
        };
        profiles.push(channel.include(&mut evidence));
    }
    super::super::coherence::resolve(evidence, &profiles)
}

#[test]
fn corroboration_preserves_the_per_channel_seventy_percent_boundary() {
    let anchor = step(64, 16.);
    let prominent = step(64, 20.);
    for n in [6, 7, 10] {
        let r = result(&[(anchor, 10), (prominent, n)]);
        assert_eq!(r.supported(), n >= 7);
        if n >= 7 {
            assert_eq!(r.dead_fraction, Some(n as f32 / 10.));
            assert_eq!(r.cutoff_ratio, Some(0.5));
        }
    }
}

#[test]
fn unmatched_transitions_and_unanchored_peaks_cannot_confirm_one_another() {
    let anchor = step(64, 16.);
    let prominent = step(64, 20.);
    assert!(!result(&[(prominent, 10), (prominent, 10)]).supported());
    assert!(!result(&[(anchor, 10), (step(63, 20.), 10)]).supported());
    assert!(!result(&[(anchor, 10), (step(64, 24.), 10)]).supported());
    // Each extreme is close to the middle, but the pair is too far apart.
    let third = step(64, 12.);
    for trials in [
        [anchor, prominent, third],
        [third, anchor, prominent],
        [prominent, third, anchor],
    ] {
        assert!(!result(&trials.map(|p| (p, 10))).supported());
    }
}

#[test]
fn a_shared_drop_cannot_bypass_a_reference_hole_or_a_residual_spur() {
    let anchor = step(64, 16.);
    let mut hole = step(64, 20.);
    hole[53] = 1e-3;
    let mut spur = step(64, 20.);
    spur[100] = 0.02;
    for other in [hole, spur, [1.; edge::BANDS]] {
        assert!(!result(&[(anchor, 10), (other, 10)]).supported());
    }
}

// Equal absolute noise, unequal treble. An unfiltered window has the
// same floor but no step. Compensate for it in the other windows so the
// mean passband and stopband stay fixed when changing the vote count.
fn floor(depth: f64, votes: usize) -> Vec<edge::Power> {
    let noise = 5e-13;
    let mut frames = vec![[noise; edge::BANDS]; 10];
    let gain = 1.0 + (10f64.powf(depth / 10.0) - 1.0) * 10.0 / votes as f64;
    for p in frames.iter_mut().take(votes) {
        p[..64].fill(noise * gain);
        // Two resolved transition bands, 10 and 25 dB below the passband.
        p[63] = noise * (1.0 + (gain - 1.0) / 10.0);
        p[64] = noise * (1.0 + (gain - 1.0) / 10_f64.powf(2.5));
    }
    frames
}

#[test]
fn a_common_floor_keeps_the_real_residual_and_separate_window_counts() {
    for reverse in [false, true] {
        for votes in [6, 7, 10] {
            let mut channels = [floor(41., 10), floor(39., votes)];
            if reverse {
                channels.reverse();
            }
            let r = resolve(channels);
            assert_eq!(r.supported(), votes >= 7);
            if votes >= 7 {
                assert_eq!(r.dead_fraction, Some(votes as f32 / 10.));
                assert_eq!(r.dead_db, Some(-39.));
                assert_eq!(r.cutoff_ratio, Some(0.5));
            }
        }
    }
}

#[test]
fn a_borderline_floor_cannot_rescue_itself_or_a_louder_neighbor() {
    assert!(!resolve([floor(39., 10)]).supported());
    assert!(!resolve([floor(39., 10), floor(39., 10)]).supported());
    assert!(!resolve([floor(41., 10), floor(36.9, 10)]).supported());
    assert!(resolve([floor(41., 10), floor(37.1, 10)]).supported());
    let mut shifted = floor(39., 10);
    for p in &mut shifted {
        p[62] = p[63];
        p[63] = p[64];
        p[64] = p[65];
    }
    assert!(!resolve([floor(41., 10), shifted]).supported());
}

#[test]
fn a_shared_brick_wall_without_a_resolved_slope_cannot_relax_the_floor() {
    // Removing all higher bins directly at the final sample rate can
    // leave the same rounding noise on both channels without resampling.
    for keep in [None, Some(63), Some(64)] {
        let mut channels = [floor(41., 10), floor(39., 10)];
        for p in channels.iter_mut().flatten() {
            if keep != Some(63) {
                p[63] = p[62];
            }
            if keep != Some(64) {
                p[64] = p[65];
            }
        }
        assert!(!resolve(channels).supported());
    }
}

#[test]
fn a_gradual_roll_off_cannot_use_the_shared_floor_to_pass() {
    // Both channels lose over 30 dB across the wide neighborhoods, but
    // only 8 dB separates the two bands straddling the proposed cutoff.
    let mut channels = [floor(41., 10), floor(39., 10)];
    for p in channels.iter_mut().flatten() {
        p[63] = p[62] * 10_f64.powf(-1.3);
        p[64] = p[62] * 10_f64.powf(-2.1);
    }
    assert!(!resolve(channels).supported());
}

#[test]
fn a_tone_a_burst_or_a_different_absolute_floor_vetoes_corroboration() {
    let anchor = floor(41., 10);
    let mut tone = floor(39., 10);
    for p in &mut tone {
        p[100] *= 2.5;
    }
    let mut burst = floor(39., 10);
    burst[4][77..].fill(1.3e-12);
    let scale = |mut frames: Vec<edge::Power>, factor: f64| {
        for sample in frames.iter_mut().flatten() {
            *sample *= factor;
        }
        frames
    };
    for other in [tone, burst, scale(floor(39., 10), 2.2)] {
        assert!(!resolve([anchor.clone(), other]).supported());
    }
    // Equal, flat and steady but much louder than a rounding floor.
    assert!(!resolve([scale(anchor, 10.), scale(floor(39., 10), 10.)]).supported());
    // Each extreme is close to the middle, but the pair is too far apart.
    let low = scale(floor(41., 10), 0.6);
    let high = scale(floor(39., 10), 1.5);
    assert!(!resolve([floor(41., 10), low, high]).supported());
}
