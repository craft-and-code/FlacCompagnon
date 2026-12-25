use super::*;

const RATE: u32 = 8_000;

fn window(meter: &mut NoiseFloorMeter, amplitude: f32, dc: f32) {
    for frame in 0..RATE / 2 {
        // Alternating signs with constant magnitude have an exact zero mean
        // and RMS equal to the chosen amplitude. Opposed channels keep it.
        let value = if frame % 2 == 0 {
            amplitude
        } else {
            -amplitude
        };
        meter.push_frame(&[dc + value, -dc - value]);
    }
}

#[test]
fn estimates_known_quiet_ac_power_and_excludes_silent_and_dc_windows() {
    let mut meter = NoiseFloorMeter::new(RATE, 2).unwrap();
    for _ in 0..2 {
        window(&mut meter, 0.0, 0.0);
        window(&mut meter, 0.0, 0.25);
        window(&mut meter, 1.0 / 1024.0, 0.25);
    }
    for _ in 0..18 {
        window(&mut meter, 0.125, 0.25);
    }
    meter.push_frame(&[0.25, 0.25]);
    let result = meter.finish();
    assert_eq!(result.complete_windows, 24);
    assert_eq!(result.eligible_windows, 20);
    assert_eq!(result.window_secs, 0.5);
    assert!((result.estimate_dbfs.unwrap() + 60.206).abs() < 0.001);
    assert!((result.median_dbfs.unwrap() + 18.0618).abs() < 0.001);
}

#[test]
fn reports_coverage_without_a_floor_for_steady_or_short_audio() {
    let mut meter = NoiseFloorMeter::new(RATE, 2).unwrap();
    for _ in 0..20 {
        window(&mut meter, 0.025, 0.0);
    }
    let steady = meter.finish();
    assert_eq!(steady.quiet_percentile_dbfs, steady.median_dbfs);
    assert!(steady.quiet_percentile_dbfs.is_some());
    assert!(steady.estimate_dbfs.is_none());

    let mut meter = NoiseFloorMeter::new(RATE, 2).unwrap();
    window(&mut meter, 0.01, 0.0);
    let short = meter.finish();
    assert_eq!(short.eligible_windows, 1);
    assert!(short.quiet_percentile_dbfs.is_none());
    assert!(short.estimate_dbfs.is_none());
}

#[test]
fn sparse_nonzero_samples_do_not_count_as_a_quiet_passage() {
    let mut meter = NoiseFloorMeter::new(RATE, 2).unwrap();
    for frame in 0..RATE / 2 {
        meter.push_frame(if frame % 2 == 0 {
            &[0.001, -0.001]
        } else {
            &[0.0, 0.0]
        });
    }
    let result = meter.finish();
    assert_eq!(result.complete_windows, 1);
    assert_eq!(result.eligible_windows, 0);
}
