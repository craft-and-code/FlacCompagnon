use super::*;
use crate::analysis::dynamics::BLOCK_FRAMES as DYN_BLOCK_FRAMES;

#[test]
fn decoded_sample_extrema_are_signed_and_preserve_float_headroom() {
    let selection = crate::AnalysisSelection::from_names(["clipping"]).unwrap();
    let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
    for frame in [[0.125, 1.25], [0.25, 0.75], [0.5, 0.25]] {
        analyzer.push_frame(&frame, None);
    }
    let summary = analyzer.finish(48_000, None);
    assert_eq!(summary.samples_per_channel, Some(3));
    assert_eq!(
        summary.pcm_range,
        Some(PcmRange {
            min: 0.125,
            max: 1.25
        })
    );
    assert_eq!(summary.clipping.peak, 1.0);
}

#[test]
fn malformed_frames_cannot_report_a_complete_sample_count_or_pcm_range() {
    let selection = crate::AnalysisSelection::from_names(["clipping", "stereo"]).unwrap();
    for malformed in [&[0.8][..], &[0.4, f32::NAN][..]] {
        let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
        analyzer.push_frame(&[-0.5, 0.5], None);
        analyzer.push_frame(malformed, None);
        let summary = analyzer.finish(48_000, None);
        assert_eq!(summary.samples_per_channel, None);
        assert_eq!(summary.pcm_range, None);
        assert_eq!(summary.stereo_side_mid, None);
        assert_eq!(summary.stereo_mid_side_energy, None);
    }
}

#[test]
fn raw_mid_side_energy_uses_half_sum_and_half_difference() {
    let selection = crate::AnalysisSelection::from_names(["stereo"]).unwrap();
    let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
    analyzer.push_frame(&[0.75, 0.25], None);
    analyzer.push_frame(&[0.5, -0.5], None);
    assert_eq!(
        analyzer.finish(48_000, None).stereo_mid_side_energy,
        Some(StereoMidSideEnergy {
            mid: 0.25,
            side: 0.3125
        })
    );

    let mut silence = StreamAnalyzer::new_selected(2, 48_000, selection);
    silence.push_frame(&[0.0, 0.0], None);
    let summary = silence.finish(48_000, None);
    assert_eq!(
        summary.stereo_mid_side_energy,
        Some(StereoMidSideEnergy {
            mid: 0.0,
            side: 0.0
        })
    );
    assert_eq!(summary.stereo_side_mid, None);
}

#[test]
fn broadband_side_mid_preserves_mono_cancellation_and_silence_states() {
    use StereoSideMid::{Measured, MidOnly, SideOnly};
    let selection = crate::AnalysisSelection::from_names(["stereo"]).unwrap();
    let measure = |frame: &[f32]| {
        let mut analyzer = StreamAnalyzer::new_selected(frame.len(), 48_000, selection);
        analyzer.push_frame(frame, None);
        analyzer.finish(48_000, None).stereo_side_mid
    };
    assert_eq!(measure(&[0.5, 0.5]), Some(MidOnly));
    assert_eq!(measure(&[0.5, -0.5]), Some(SideOnly));
    assert_eq!(measure(&[0.0, 0.0]), None);
    assert_eq!(measure(&[0.5]), None);
    assert_eq!(measure(&[0.5, 0.0, 0.5]), None);
    assert_eq!(
        measure(&[0.5, 0.0]),
        Some(Measured {
            side_to_mid_db: 0.0
        })
    );
    let Some(Measured { side_to_mid_db }) = measure(&[0.75, 0.25]) else {
        panic!("expected a finite Side/Mid ratio");
    };
    // The difference is half the sum, so there is one quarter as much power.
    assert!((side_to_mid_db + 6.0206).abs() < 0.0001);
}

#[test]
fn spectral_rolloff_retains_out_of_phase_tones_and_uses_power() {
    let sample_rate = 48_000;
    let selection = crate::AnalysisSelection::from_names(["spectrum"]).expect("known analysis");
    // Bin-aligned tones contribute power in proportion to amplitude squared.
    // At 0.25 amplitude the high tone contributes 11% of power, while at
    // 0.4 it contributes 25%. In a mono mix either high tone would vanish.
    for (high_amplitude, expected_bin) in [(0.25, 200), (0.4, 1600)] {
        let mut analyzer = StreamAnalyzer::new_selected(2, sample_rate, selection);
        for frame in 0..FFT_SIZE {
            let angle = std::f64::consts::TAU * frame as f64 / FFT_SIZE as f64;
            let low = (angle * 200.0).sin() as f32 * 0.7;
            let high = (angle * 1600.0).sin() as f32 * high_amplitude;
            analyzer.push_frame(&[low + high, low - high], None);
        }
        let bin_hz = f64::from(sample_rate) / FFT_SIZE as f64;
        let rolloff = analyzer
            .finish(sample_rate, None)
            .spectral_rolloff_85_hz
            .unwrap();
        assert!(
            (rolloff - expected_bin as f64 * bin_hz).abs() <= bin_hz,
            "{rolloff}"
        );
    }
}

/// A pure sine has a crest factor of exactly sqrt(2) == 3.01 dB; the DR
/// estimate on a steady full-scale sine must land there.
#[test]
fn dr_of_a_pure_sine_is_3db() {
    let mut a = StreamAnalyzer::new(1, 44_100);
    let rate = 44_100.0f64;
    for n in 0..(DYN_BLOCK_FRAMES * 2) {
        let s = (2.0 * std::f64::consts::PI * 1000.0 * n as f64 / rate).sin() as f32 * 0.9;
        a.push_frame(&[s], None);
    }
    let summary = a.finish(44_100, None);
    let dr = summary.dr_db.expect("dr computed");
    assert!((dr - 3.01).abs() < 0.1, "dr = {dr}");
}

/// A hard-clipped ("brickwalled") sine approaches a square wave whose
/// crest factor tends to 0 dB — the loudness-war signature.
#[test]
fn dr_of_a_squashed_sine_is_low() {
    let mut a = StreamAnalyzer::new(1, 44_100);
    let rate = 44_100.0f64;
    for n in 0..(DYN_BLOCK_FRAMES * 2) {
        let raw = (2.0 * std::f64::consts::PI * 1000.0 * n as f64 / rate).sin() * 8.0;
        let s = raw.clamp(-0.98, 0.98) as f32;
        a.push_frame(&[s], None);
    }
    let summary = a.finish(44_100, None);
    let dr = summary.dr_db.expect("dr computed");
    assert!(dr < 1.0, "dr = {dr}");
}

/// Silence yields no DR value rather than a bogus number.
#[test]
fn dr_of_silence_is_none() {
    let mut a = StreamAnalyzer::new(1, 44_100);
    for _ in 0..(DYN_BLOCK_FRAMES + 10) {
        a.push_frame(&[0.0], None);
    }
    let summary = a.finish(44_100, None);
    assert!(summary.dr_db.is_none());
}

#[test]
fn float_dr_is_gain_invariant_even_above_full_scale() {
    let selection = crate::AnalysisSelection::from_names(["dynamics"]).expect("known analysis");
    let mut readings = Vec::new();
    for peak in [0.9f32, 1.8] {
        let mut analyzer = StreamAnalyzer::new_selected(1, 48_000, selection);
        // A quarter-rate sine has samples [0, A, 0, -A]. Complete periods
        // give exactly RMS=A/sqrt(2), independently of the implementation.
        for frame in 0..131_072 * 2 {
            let sample = match frame % 4 {
                1 => peak,
                3 => -peak,
                _ => 0.0,
            };
            analyzer.push_frame(&[sample], None);
        }
        let summary = analyzer.finish(48_000, None);
        let dr = summary.dr_db.expect("crest factor");
        let expected = (20.0 * std::f64::consts::SQRT_2.log10()) as f32;
        assert!((dr - expected).abs() < 0.0001, "peak={peak}, DR={dr}");
        assert!((summary.crest_factor_db.unwrap() - expected).abs() < 0.0001);
        assert!((summary.rms_dbfs.unwrap() - (20.0 * peak.log10() - expected)).abs() < 0.0001);
        // Preserve the existing clipping payload used by authenticity.
        assert_eq!(summary.clipping.peak, peak.min(1.0));
        readings.push(dr);
    }
    assert!((readings[0] - readings[1]).abs() < 0.0001);
}

#[test]
fn dr_uses_the_loudest_twenty_percent_of_multiple_blocks() {
    let selection = crate::AnalysisSelection::from_names(["dynamics"]).expect("known analysis");
    let mut analyzer = StreamAnalyzer::new_selected(1, 44_100, selection);
    // Six specified equal-length blocks: ceil(6*20%)=2. The two greatest
    // powers are 0.8² and 0.6²; their mean is 0.5 and the global peak is 0.8.
    for amplitude in [0.1f32, 0.8, 0.2, 0.4, 0.6, 0.3] {
        for _ in 0..131_072 {
            analyzer.push_frame(&[amplitude], None);
        }
    }
    let dr = analyzer
        .finish(44_100, None)
        .dr_db
        .expect("loud-passage crest factor");
    let expected = (20.0 * (0.8f64 / 0.5f64.sqrt()).log10()) as f32;
    assert!(
        (dr - expected).abs() < 0.0001,
        "DR={dr}, expected={expected}"
    );
}

#[test]
fn stereo_silence_has_no_fake_stereo_finding() {
    let selection = crate::AnalysisSelection::from_names(["stereo"]).expect("known analysis");
    let mut analyzer = StreamAnalyzer::new_selected(2, 44_100, selection);
    for _ in 0..1000 {
        analyzer.push_frame(&[0.0, 0.0], None);
    }
    assert!(!analyzer.finish(44_100, None).fake_stereo);
}

#[test]
fn stereo_clipping_and_final_true_peak_reach_the_analysis_summary() {
    let selection = crate::AnalysisSelection::from_names(["clipping"]).expect("known analysis");
    let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
    for _ in 0..3 {
        analyzer.push_frame(&[1.0, 0.2], None);
    }
    // Give the final two-sample pulse an independent FIR history.
    for _ in 0..12 {
        analyzer.push_frame(&[0.0, 0.0], None);
    }
    analyzer.push_frame(&[0.0, 0.9], None);
    analyzer.push_frame(&[0.0, 0.9], None);
    let summary = analyzer.finish(48_000, None);
    assert_eq!(summary.clipping.clip_events, 1);
    assert!(summary.clipping.true_peak > 1.09);
}

#[test]
fn loudness_with_md5_constructs_and_runs_only_the_loudness_meter() {
    let selection = crate::AnalysisSelection::from_names(["loudness", "flac-md5"]).expect("names");
    let mut analyzer = StreamAnalyzer::new_selected(2, 44_100, selection);
    assert!(analyzer.loudness.is_some());
    assert!(analyzer.spectrum.is_none());
    assert!(analyzer.upsampling.is_none());
    assert!(analyzer.true_peak.is_none() && analyzer.bit_depth.is_none());
    assert!(analyzer.discontinuities.is_none() && analyzer.local_phase.is_none());
    assert!(analyzer.high_frequency_stereo.is_none() && analyzer.dc_offset.is_none());
    for i in 0..176_400 {
        let sample = (2.0 * std::f32::consts::PI * 1_000.0 * i as f32 / 44_100.0).sin() * 0.1;
        analyzer.push_frame(&[sample, sample], Some(&[123, 123]));
    }
    assert!(analyzer.spectrum.is_none() && analyzer.dynamics.is_none());
    assert_eq!(analyzer.l_energy, 0.0);
    let summary = analyzer.finish(44_100, Some(16));
    assert!(summary.integrated_lufs.is_some());
    assert!(summary.spectrum_db.is_empty());
    assert!(summary.real_bit_depth.is_none());
    assert_eq!(summary.clipping.peak, 0.0);
}

#[test]
fn three_measurements_do_not_construct_other_meters() {
    let selection = crate::AnalysisSelection::from_names(["bit-depth", "phase", "fingerprints"])
        .expect("names");
    let analyzer = StreamAnalyzer::new_selected(2, 44_100, selection);
    assert!(analyzer.bit_depth.is_some() && analyzer.local_phase.is_some());
    assert!(analyzer.loudness.is_none() && analyzer.true_peak.is_none());
    assert!(analyzer.spectrum.is_none() && analyzer.upsampling.is_none());
    assert!(analyzer.high_frequency_stereo.is_none() && analyzer.discontinuities.is_none());
}

#[test]
fn only_high_rate_authenticity_needs_the_upsampling_meter() {
    let authenticity = AnalysisSelection::from_names(["authenticity"]).expect("known analysis");
    let spectrum = AnalysisSelection::from_names(["spectrum"]).expect("known analysis");
    for (rate, selection, enabled) in [
        (48_000, authenticity, false),
        (96_000, spectrum, false),
        (96_000, authenticity, true),
    ] {
        let analyzer = StreamAnalyzer::new_selected(2, rate, selection);
        assert_eq!(analyzer.upsampling.is_some(), enabled);
    }
}

#[test]
fn inverting_a_channel_preserves_cutoff_and_track_levels_even_for_short_files() {
    let selection = AnalysisSelection::from_names(["spectrum", "dynamics", "phase"]).unwrap();
    for length in [2048, 8192 * 3] {
        let measure = |polarity: f32| {
            let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
            for n in 0..length {
                let s = [0.0, 0.5, 0.0, -0.5][n % 4]; // 12 kHz
                analyzer.push_frame(&[s, polarity * s], None);
            }
            analyzer.finish(48_000, None)
        };
        let normal = measure(1.0);
        let opposite = measure(-1.0);
        assert!(normal.cutoff_hz >= 12_000.0);
        assert_eq!(normal.cutoff_hz, opposite.cutoff_hz);
        assert_eq!(normal.spectrum_db, opposite.spectrum_db);
        assert!(opposite.phase_inverted && !opposite.digital_silence);
        assert!((opposite.rms_dbfs.unwrap() + 9.0309).abs() < 0.0001);
        assert!((opposite.crest_factor_db.unwrap() - 3.0103).abs() < 0.0001);
    }
}

#[test]
fn a_common_bass_does_not_hide_opposed_treble_or_a_quiet_surround_channel() {
    let selection = AnalysisSelection::from_names(["spectrum"]).unwrap();
    for channels in [2, 3] {
        let mut analyzer = StreamAnalyzer::new_selected(channels, 48_000, selection);
        for n in 0..8192 {
            let tone = |bin: f64| (std::f64::consts::TAU * n as f64 * bin / 8192.0).sin() as f32;
            let bass = 0.5 * tone(100.0);
            let treble = 0.125 * tone(3000.0);
            if channels == 2 {
                analyzer.push_frame(&[bass + treble, bass - treble], None);
            } else {
                analyzer.push_frame(&[bass, bass, treble], None);
            }
        }
        let summary = analyzer.finish(48_000, None);
        // Power ratio is 1/16 when both channels carry treble, 1/32
        // when only the third channel does. Independent normalization
        // of each channel would incorrectly boost that quieter channel.
        let expected = if channels == 2 { -12.0412 } else { -15.0515 };
        assert!((summary.spectrum_db[3000] - expected).abs() < 0.001);
        assert!(summary.cutoff_hz >= 17_578.0);
    }
}

#[test]
fn whole_track_levels_count_silent_channels_and_a_tail_too_short_for_dr() {
    let selection = AnalysisSelection::from_names(["dynamics"]).unwrap();
    let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
    for _ in 0..131_072 {
        analyzer.push_frame(&[0.5, 0.0], None);
    }
    for _ in 0..16_384 {
        analyzer.push_frame(&[0.0, 0.0], None);
    }
    let summary = analyzer.finish(48_000, None);
    // Mean square = 0.5² × 1/2 × 8/9 = 1/9, so crest = 0.5 / (1/3).
    assert!((summary.rms_dbfs.unwrap() + 9.542425).abs() < 0.0001);
    assert!((summary.crest_factor_db.unwrap() - 3.521825).abs() < 0.0001);
    assert!((summary.dr_db.unwrap() - 3.0103).abs() < 0.0001);
}

#[test]
fn empty_silent_or_invalid_frames_never_give_plausible_track_levels() {
    let selection = AnalysisSelection::from_names(["dynamics", "spectrum"]).unwrap();
    for tail in [&[][..], &[0.2], &[0.1, f32::NAN], &[f32::INFINITY, 0.1]] {
        let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
        analyzer.push_frame(&[0.25, 0.25], None);
        analyzer.push_frame(tail, None);
        let summary = analyzer.finish(48_000, None);
        assert!(summary.rms_dbfs.is_none() && summary.crest_factor_db.is_none());
        assert!(summary.spectrum_db.is_empty());
    }
    for frames in [0, 8192] {
        let mut analyzer = StreamAnalyzer::new_selected(2, 48_000, selection);
        for _ in 0..frames {
            analyzer.push_frame(&[0.0, 0.0], None);
        }
        let summary = analyzer.finish(48_000, None);
        assert!(summary.rms_dbfs.is_none() && summary.crest_factor_db.is_none());
        assert_eq!(summary.cutoff_hz, 0.0);
        assert_eq!(summary.digital_silence, frames > 0);
    }
}
