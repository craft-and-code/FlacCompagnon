use super::*;

#[test]
fn rolloff_counts_positive_and_negative_power_without_doubling_dc_or_nyquist() {
    // At 8 kHz the five bins span 0 through 4 kHz in 1 kHz steps.
    // Reuniting conjugates puts the DC-heavy example at 2 kHz (106/110),
    // and the Nyquist-heavy example also at 2 kHz (100/110).
    assert_eq!(
        rolloff_85_hz(&[86.0, 0.0, 10.0, 0.0, 4.0], 8_000),
        Some(2_000.0)
    );
    assert_eq!(
        rolloff_85_hz(&[0.0, 0.0, 50.0, 0.0, 10.0], 8_000),
        Some(2_000.0)
    );
}

#[test]
fn rolloff_is_unavailable_without_finite_spectral_energy() {
    assert_eq!(rolloff_85_hz(&[0.0; 5], 8_000), None);
    assert_eq!(rolloff_85_hz(&[0.0, f64::NAN, 1.0], 8_000), None);
}

#[test]
fn cutoff_of_full_band_noise_is_near_nyquist() {
    let spec = vec![0.0f32; 4097];
    let (hz, ratio) = detect_cutoff(&spec, 44100, 8192);
    assert!(ratio > 0.9, "ratio was {ratio} (hz {hz})");
}

#[test]
fn cutoff_of_band_limited_signal_is_detected() {
    // Content up to bin 2900 (~15.6 kHz at 44.1k/8192), dead above.
    let mut spec = vec![-140.0f32; 4097];
    for s in spec.iter_mut().take(2900) {
        *s = 0.0;
    }
    let (hz, ratio) = detect_cutoff(&spec, 44100, 8192);
    assert!((hz - 15600.0).abs() < 400.0, "hz was {hz}");
    assert!(ratio < 0.75, "ratio was {ratio}");
}

#[test]
fn faint_hf_content_still_counts() {
    // Content that decays to -80 dB near Nyquist is genuine, not a cutoff.
    let mut spec = vec![0.0f32; 4097];
    for (i, s) in spec.iter_mut().enumerate() {
        *s = -80.0 * (i as f32 / 4096.0); // 0 dB at DC down to -80 dB at Nyquist
    }
    let (_, ratio) = detect_cutoff(&spec, 44100, 8192);
    assert!(ratio > 0.9, "ratio was {ratio}");
}

#[test]
fn cliff_is_measured() {
    // 0 dB up to ~15.6 kHz then a drop to -120 dB.
    let mut spec = vec![-120.0f32; 4097];
    for s in spec.iter_mut().take(2900) {
        *s = 0.0;
    }
    let (cliff, above) = cutoff_context(&spec, 44100, 8192, 15600.0);
    assert!(cliff > 80.0, "cliff was {cliff}");
    assert!(above < -100.0, "above was {above}");
}

#[test]
fn short_tone_is_measured_even_after_a_full_window_of_silence() {
    // At 96 kHz, a 1.5 kHz tone has exactly 64 samples per cycle.
    for prefix in [0, FFT_SIZE] {
        let mut meter = SpectrumMeter::new(2);
        for _ in 0..prefix {
            meter.push_frame(&[0., 0.]);
        }
        for i in 0..FFT_SIZE / 2 {
            let s = (std::f32::consts::TAU * i as f32 / 64.).sin();
            meter.push_frame(&[s, -s]);
        }
        let (spectrum, rolloff) = meter.finish(96_000);
        let (edge, _) = detect_cutoff(&spectrum, 96_000, FFT_SIZE);
        assert!((1_500.0..1_800.0).contains(&edge), "{edge}");
        assert!((rolloff.unwrap() - 1500.).abs() <= 2. * 96_000. / FFT_SIZE as f64);
    }
}

#[test]
fn one_audible_frame_after_silence_has_a_flat_spectrum() {
    let mut meter = SpectrumMeter::new(1);
    for _ in 0..FFT_SIZE {
        meter.push_frame(&[0.0]);
    }
    meter.push_frame(&[0.25]);
    let (spectrum, rolloff) = meter.finish(48_000);
    assert!(spectrum.iter().all(|db| db.abs() < 0.001));
    assert!((rolloff.unwrap() - 0.85 * 24_000.).abs() <= 48_000. / FFT_SIZE as f64);
}

#[test]
fn an_isolated_impulse_at_a_full_window_boundary_keeps_its_flat_spectrum() {
    let sample_rate = 48_000;
    for (prefix, offset) in [(0, 0), (FFT_SIZE, 0), (0, FFT_SIZE - 1)] {
        let mut meter = SpectrumMeter::new(2);
        for i in 0..prefix + FFT_SIZE {
            let right = if i == prefix + offset { -0.5 } else { 0.0 };
            meter.push_frame(&[0.0, right]);
        }
        let (spectrum, rolloff) = meter.finish(sample_rate);
        let (cutoff, _) = detect_cutoff(&spectrum, sample_rate, FFT_SIZE);
        assert_eq!(cutoff, f64::from(sample_rate / 2));
        assert!(spectrum.iter().all(|db| db.abs() < 0.001));
        assert!(
            (rolloff.unwrap() - 0.85 * f64::from(sample_rate / 2)).abs()
                <= f64::from(sample_rate) / FFT_SIZE as f64
        );
    }
}

#[test]
fn partial_tail_does_not_move_a_measurable_full_window_cutoff() {
    let measure = |tail| {
        let mut meter = SpectrumMeter::new(1);
        for i in 0..FFT_SIZE {
            let s = (std::f64::consts::TAU * i as f64 / 64.).sin() as f32;
            meter.push_frame(&[s]);
        }
        for i in 0..tail {
            meter.push_frame(&[if i % 2 == 0 { 1.0 } else { -1.0 }]);
        }
        meter.finish(96_000)
    };
    assert_eq!(measure(0), measure(FFT_SIZE - 1));
}
