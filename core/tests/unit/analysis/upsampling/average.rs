use super::*;
use crate::analysis::upsampling::average as spectrum;

#[test]
fn averaging_linear_power_exposes_a_loud_broadband_interruption() {
    // At band 64 the geometric average of the four tails is −75 dB.
    // The true mean power is ~0.25 (−6 dB), far too high for a stopband.
    let mut limited = [1.0; edge::BANDS];
    limited[64..].fill(1e-10);
    let mut windows = [limited; 4];
    let (cutoff, votes) = spectrum::locate(&windows).0.expect("known power step");
    assert_eq!(votes, 4);
    assert_eq!(cutoff.band, 64.0);
    assert!((cutoff.residual_db + 100.0).abs() < 1e-6);
    windows[3] = [1.0; edge::BANDS];
    assert!(spectrum::locate(&windows).0.is_none());
}

#[test]
fn quiet_broadband_passages_still_count_against_a_loud_filtered_passage() {
    // The time-averaged spectrum alone would pass in both cases.
    let mut limited = [1.0; edge::BANDS];
    limited[64..].fill(1e-10);
    for votes in [6, 7] {
        let mut channel = Channel::default();
        channel.powers.resize(votes, limited);
        channel.powers.resize(10, [1e-8; edge::BANDS]);
        let mut evidence = Evidence::default();
        channel.include(&mut evidence);
        assert_eq!(evidence.dead_fraction, Some(votes as f32 / 10.0));
    }
}

// Mix a strong bass tone with Fourier-interpolated noise. The useful
// treble is over 80 dB below the dominant band, as on a quiet acoustic take.
fn bass(i: usize) -> f32 {
    (0.5 * (std::f64::consts::TAU * 3.0 * i as f64 / WINDOW as f64).sin()) as f32
}

#[test]
fn quiet_interpolated_treble_survives_opposite_polarity_and_variable_gain() {
    let low = signal(WINDOW / 2, 0.35);
    let mut meter = analyzer(2);
    for gain in [1.0, -0.5, 0.25, -0.75] {
        for n in 0..PERIOD {
            let i = n % WINDOW;
            let x = gain * (bass(i) + 1e-4 * low[i]);
            meter.push_frame(&[x, -x], None);
        }
    }
    let summary = meter.finish(RATE, None);
    let ratio = summary.mdct_cutoff_ratio.expect("known half-rate source");
    assert!((ratio - 0.5).abs() < 0.025, "{ratio}");
    assert_eq!(summary.mdct_dead_fraction, Some(1.0));
    assert!(summary.mdct_dead_db.is_some_and(|db| db < -40.0));
}

#[test]
fn a_quiet_full_band_channel_vetoes_an_averaged_edge_in_either_order() {
    let (low, full) = controls();
    for wide in [0, 1] {
        let mut meter = analyzer(2);
        for n in 0..4 * PERIOD {
            let i = n % WINDOW;
            let mut frame = [bass(i) + 1e-4 * low[i]; 2];
            frame[wide] = 0.01 * (bass(i) + 1e-4 * full[i]);
            meter.push_frame(&frame, None);
        }
        assert!(!flagged(meter));
    }
}

#[test]
fn a_single_ultrasonic_line_can_veto_an_otherwise_deep_average() {
    let mut limited = [1.0; edge::BANDS];
    limited[64..].fill(1e-10);
    // Mean residual below −40 dB, strongest residual band above −24 dB.
    limited[110] = 0.0045;
    assert!(spectrum::locate(&[limited; 4]).0.is_none());
}

#[test]
fn mirrored_energy_only_supports_a_transition_near_the_source_nyquist() {
    // At band 64 the filter has already lost half its amplitude, but its
    // steepest slope is later. A brick wall at band 71 without that initial
    // transition is unrelated to the presumed doubling.
    let mut filtered = [1.0; edge::BANDS];
    filtered[64..71].fill(0.25);
    // At band 68 only two of the five following bins are in the stopband.
    // With a 60 dB stopband their mean drop is 24 dB, below the ordinary
    // 32 dB requirement. This isolates the extended transition check.
    filtered[71..].fill(1e-6);
    let (cutoff, votes) = spectrum::half_rate(&[filtered; 20]).expect("finite transition");
    assert_eq!(cutoff.band, 71.0);
    assert_eq!(votes, 20);
    filtered[64..71].fill(1.0);
    assert!(spectrum::half_rate(&[filtered; 20]).is_none());
}
