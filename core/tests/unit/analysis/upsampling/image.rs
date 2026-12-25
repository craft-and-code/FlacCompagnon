use super::*;
use std::f64::consts::TAU;

// Fourier interpolation fixes the true bandwidth independently of the
// detector. Multiplication by (-1)^n reflects the low tones around Nyquist,
// as would a small gain mismatch between the even and odd output samples.
fn trial(windows: usize, gain: f64, offset: impl Fn(usize) -> f64, spur: bool) -> bool {
    let treble = signal(WINDOW / 2, 0.35);
    let mut meter = analyzer(1);
    for frame in 0..windows {
        let phase = TAU * frame as f64 / 7.0;
        let shift = offset(frame);
        for i in 0..PERIOD {
            let t = TAU * (i % WINDOW) as f64 / WINDOW as f64;
            // End the bass below the lowest possible reference band. A
            // separate bass cutoff in the search range would confound this
            // check of the interpolated treble.
            let bass = |angle: f64| {
                [5, 12, 19, 26, 33, 40, 47, 54]
                    .into_iter()
                    .map(|bin| (f64::from(bin) * t + angle).sin())
                    .sum::<f64>()
                    * 0.06
            };
            let image = bass(phase + shift) * if i % 2 == 0 { gain } else { -gain };
            let extra = if spur { 2e-6 * (921.0 * t).cos() } else { 0.0 };
            let x = bass(phase) + image + extra + f64::from(treble[i % WINDOW]) * 1e-4;
            meter.push_frame(&[x as f32], None);
        }
    }
    flagged(meter)
}

#[test]
fn faint_interpolation_image_does_not_hide_a_quiet_half_rate_source() {
    assert!(trial(28, 1e-4, |_| 0.0, false));
    // A fixed delay can reverse the image polarity.
    assert!(trial(28, -1e-4, |_| 0.0, false));
}

#[test]
fn matching_upper_band_energy_with_unrelated_phase_is_not_an_image() {
    assert!(!trial(28, 1e-4, |i| TAU * i as f64 / 4.0, false));
    assert!(!trial(28, 1e-4, |_| 0.0, true));
}

#[test]
fn a_short_or_loud_replica_cannot_override_the_residual_check() {
    assert!(!trial(8, 1e-4, |_| 0.0, false));
    assert!(!trial(28, 0.01, |_| 0.0, false));
}
