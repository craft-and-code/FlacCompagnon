use super::*;

#[test]
fn numbers_use_a_minus_sign_but_never_a_negative_zero() {
    assert_eq!(number(-19.94, 1), "−19.9");
    assert_eq!(number(-0.04, 1), "0.0");
    assert_eq!(measured(Some(f64::NEG_INFINITY), 1, "dBTP"), MISSING);
    assert_eq!(measured(Some(-6.1), 1, "dBTP"), "−6.1 dBTP");
    assert_eq!(measured(None, 1, "dB"), MISSING);
}

#[test]
fn lengths_and_sizes_grow_into_larger_units() {
    assert_eq!(clock(59.6), "1:00");
    assert_eq!(clock(3_725.0), "1:02:05");
    assert_eq!(clock(f64::NAN), "0:00");
    assert_eq!(size(31_944_256), "31.9 MB");
    assert_eq!(size(12_345_678_901), "12.3 GB");
    assert_eq!(rate(44_100), "44.1 kHz");
    assert_eq!(rate(2_822_400), "2.8224 MHz");
}

#[test]
fn axis_steps_are_round_and_bounded() {
    assert_eq!(step(22.05, 5.0), 5.0);
    assert_eq!(step(48.0, 5.0), 10.0);
    assert_eq!(time_step(181.0, 7.0), 30.0);
    for duration in [0.001, 0.4, 3.0, 61.0, 4000.0, 90_000.0] {
        assert!(
            duration / time_step(duration, 7.0) <= 7.0 + 1e-6,
            "{duration}"
        );
    }
}
