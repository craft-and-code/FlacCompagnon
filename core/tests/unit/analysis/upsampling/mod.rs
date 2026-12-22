mod average;
mod coherence;
mod image;

use super::*;
use crate::analysis::{analyzer::StreamAnalyzer, detections::classify};
use crate::transcode::LatticeSkip;
use crate::AnalysisSelection;

const RATE: u32 = 96_000;

#[test]
fn sampling_keeps_both_ends_and_spans_the_track_after_repeated_thinning() {
    // Each scalar stands for one candidate window with a known time stamp.
    for count in [
        0, 1, 239, 240, 241, 479, 480, 481, 959, 960, 961, 12_345, 250_003,
    ] {
        let mut windows = Windows::new();
        let mut buffer = Vec::new();
        for i in 0..count {
            buffer.push(i as f32);
            windows.take(&mut buffer);
            assert!(buffer.is_empty());
            assert!(windows.grid.len() <= 2 * MAX_WINDOWS);
        }
        let selected = windows.selected();
        assert_eq!(selected.len(), count.min(MAX_WINDOWS));
        if count == 0 {
            continue;
        }
        let positions: Vec<_> = selected.iter().map(|w| w[0] as usize).collect();
        assert_eq!(positions.first(), Some(&0));
        assert_eq!(positions.last(), Some(&(count - 1)));
        assert!(positions.windows(2).all(|pair| pair[0] < pair[1]));
        if count > MAX_WINDOWS {
            let ideal_step = (count - 1) as f64 / (MAX_WINDOWS - 1) as f64;
            for (i, &position) in positions.iter().enumerate() {
                let error = (position as f64 - i as f64 * ideal_step).abs();
                assert!(error <= 1.5 * ideal_step, "{position} in {count}");
            }
        }
    }
}

fn analyzer(channels: usize) -> StreamAnalyzer {
    let selection = AnalysisSelection::from_names(["authenticity"]).expect("known analysis");
    StreamAnalyzer::new_selected(channels, RATE, selection)
}

fn flagged(analyzer: StreamAnalyzer) -> bool {
    let summary = analyzer.finish(RATE, None);
    classify(
        &summary,
        RATE,
        None,
        None,
        Err(LatticeSkip::UnsupportedRate(RATE)),
    )
    .upsampling
}

// Reference conversion by Fourier interpolation, independent of both
// the MDCT and the resampler used to build the external WAV corpus.
fn signal(source_len: usize, gain: f64) -> Vec<f32> {
    use rustfft::{num_complex::Complex, FftPlanner};
    let mut seed = 41_u64;
    let mut source: Vec<_> = (0..source_len)
        .map(|_| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            let x = f64::from((seed >> 32) as i32) / 2147483648.0;
            Complex::new(x, 0.0)
        })
        .collect();
    let mut planner = FftPlanner::<f64>::new();
    planner.plan_fft_forward(source_len).process(&mut source);
    // Drop the unpaired Nyquist bin and preserve the conjugate pairs.
    let mut out = vec![Complex::default(); WINDOW];
    let half = source_len / 2;
    out[..half].copy_from_slice(&source[..half]);
    out[WINDOW - half + 1..].copy_from_slice(&source[half + 1..]);
    planner.plan_fft_inverse(WINDOW).process(&mut out);
    out.iter()
        .map(|z| {
            let q = (z.re * gain * 32768.0 / source_len as f64).round();
            (q.clamp(-32768.0, 32767.0) / 32768.0) as f32
        })
        .collect()
}

fn push(meter: &mut StreamAnalyzer, periods: usize, sample: impl Fn(usize) -> f32) {
    for i in 0..periods * PERIOD {
        meter.push_frame(&[sample(i % WINDOW)], None);
    }
}

fn controls() -> (Vec<f32>, Vec<f32>) {
    (signal(WINDOW / 2, 0.35), signal(WINDOW, 0.35))
}

#[test]
fn inverted_stereo_cannot_hide_a_limited_bandwidth_channel() {
    let mut meter = analyzer(2);
    let low = signal(WINDOW / 2, 0.35);
    for &low in low.iter().cycle().take(3 * PERIOD) {
        meter.push_frame(&[low, -low], None);
    }
    assert!(flagged(meter));
}

#[test]
fn a_wideband_channel_vetoes_a_low_pass_channel_in_either_order() {
    let (low, full) = controls();
    for wide in [0, 1, 5] {
        let mut meter = analyzer(6);
        for i in 0..3 * PERIOD {
            let mut frame = [low[i % WINDOW]; 6];
            frame[wide] = full[i % WINDOW];
            meter.push_frame(&frame, None);
        }
        assert!(!flagged(meter));
    }
}

#[test]
fn silent_channels_and_leading_silence_do_not_dilute_active_evidence() {
    let mut meter = analyzer(2);
    for _ in 0..2 * PERIOD {
        meter.push_frame(&[0.0; 2], None);
    }
    for &low in signal(WINDOW / 2, 0.35).iter().cycle().take(3 * PERIOD) {
        meter.push_frame(&[0.0, low], None);
    }
    assert!(flagged(meter));
}

#[test]
fn silent_and_incomplete_windows_supply_no_evidence() {
    let mut meter = analyzer(1);
    for _ in 0..PERIOD {
        meter.push_frame(&[0.0], None);
    }
    for _ in 0..PERIOD - 1 {
        meter.push_frame(&[0.5], None);
    }
    assert_eq!(meter.finish(RATE, None).mdct_dead_fraction, None);
}

#[test]
fn each_channel_needs_persistent_evidence_across_active_windows() {
    let mut meter = analyzer(2);
    let (low, full) = controls();
    for i in 0..6 * PERIOD {
        let other = if i < 3 * PERIOD { &low } else { &full };
        meter.push_frame(&[low[i % WINDOW], other[i % WINDOW]], None);
    }
    // Pooling these observations would pass at 75%. The second
    // channel alone has only 50% narrow windows and must veto the flag.
    assert!(!flagged(meter));
}

#[test]
fn malformed_tail_invalidates_previously_collected_windows() {
    for bad in [&[][..], &[0.0][..], &[0.0, f32::NAN][..]] {
        let mut meter = analyzer(2);
        for &low in signal(WINDOW / 2, 0.35).iter().cycle().take(3 * PERIOD) {
            meter.push_frame(&[low; 2], None);
        }
        meter.push_frame(bad, None);
        assert!(meter.finish(RATE, None).mdct_dead_fraction.is_none());
    }
}

#[test]
fn a_high_cutoff_on_one_channel_cannot_be_averaged_down() {
    // At 96 kHz, the second edge lies at 42 kHz (87.5% of Nyquist).
    let low = signal(WINDOW / 2, 0.35);
    let high = signal(WINDOW * 7 / 8, 0.35);
    let mut meter = analyzer(2);
    for i in 0..3 * PERIOD {
        meter.push_frame(&[low[i % WINDOW], high[i % WINDOW]], None);
    }
    assert!(!flagged(meter));
}

#[test]
fn late_audio_counts_as_much_as_the_same_passage_at_the_start() {
    // The passages lie on opposite sides of a long silence. A prefix-only
    // implementation measures just the first one. A tracker that includes
    // silent windows in the denominator would miss the low-only control.
    let mut low_first = UpsamplingMeter::new(1);
    let mut low_last = UpsamplingMeter::new(1);
    let mut after_silence = UpsamplingMeter::new(1);
    let periods = 2 * MAX_WINDOWS + 96;
    let (limited, full) = controls();
    for i in 0..periods * PERIOD {
        let period = i / PERIOD;
        let (early, late) = (period < 24, period >= periods - 24);
        let (low, high) = if early || late {
            (limited[i % WINDOW], full[i % WINDOW])
        } else {
            (0.0, 0.0)
        };
        low_first.push_frame(&[if early { low } else { high }]);
        low_last.push_frame(&[if late { low } else { high }]);
        after_silence.push_frame(&[if late { low } else { 0.0 }]);
    }
    for meter in [low_first, low_last] {
        let fraction = meter.finish().dead_fraction.expect("two active passages");
        assert!((0.4..=0.6).contains(&fraction), "{fraction}");
    }
    assert_eq!(after_silence.finish().dead_fraction, Some(1.0));
}

#[test]
fn interpolated_16_bit_noise_retains_its_edge_at_quiet_and_clipped_levels() {
    for gain in [0.01, 0.35, 1.0] {
        let samples = signal(WINDOW / 2, gain);
        let mut meter = analyzer(1);
        push(&mut meter, 4, |i| samples[i]);
        let s = meter.finish(RATE, None);
        let edge = s.mdct_cutoff_ratio.expect("known half-rate source");
        assert!((edge - 0.5).abs() <= 0.03, "{gain}: {edge}");
        let residual = s.mdct_dead_db.expect("measured stopband");
        if gain == 1.0 {
            assert!(samples.iter().filter(|x| x.abs() >= 0.9997).count() > 20);
            assert!(residual > -40.0, "exercise the clipping check");
        }
        let d = classify(
            &s,
            RATE,
            Some(16),
            Some(16),
            Err(LatticeSkip::UnsupportedRate(RATE)),
        );
        assert!(
            d.upsampling && d.detail.contains("residual"),
            "{}",
            d.detail
        );
    }
}

#[test]
fn tones_near_a_plausible_cutoff_do_not_supply_a_passband() {
    for hz in [997.3, 18000.0, 22050.0, 24000.0] {
        let mut meter = analyzer(1);
        push(&mut meter, 4, |i| {
            let t = i as f64 / f64::from(RATE);
            (0.7 * (std::f64::consts::TAU * hz * t).sin()) as f32
        });
        assert!(!flagged(meter), "{hz}");
    }
}

#[test]
fn inadequate_or_changing_edges_cannot_establish_persistence() {
    let (low, full) = controls();
    let other = signal(WINDOW / 4, 0.35);
    let mut short = analyzer(1);
    push(&mut short, 2, |i| low[i]);
    assert!(!flagged(short));
    let mut changing = analyzer(1);
    push(&mut changing, 4, |i| low[i]);
    push(&mut changing, 4, |i| other[i]);
    assert!(!flagged(changing));
    for n in [6, 7] {
        let mut meter = analyzer(1);
        push(&mut meter, n, |i| low[i]);
        push(&mut meter, 10 - n, |i| full[i]);
        assert_eq!(flagged(meter), n == 7, "{n}/10");
    }
}

#[test]
fn unrelated_noise_and_a_narrow_ultrasonic_peak_veto_a_quiet_tail() {
    let low = signal(WINDOW / 2, 0.35);
    let noise = signal(WINDOW, 0.02);
    for spur in [false, true] {
        let mut meter = analyzer(1);
        push(&mut meter, 4, |i| {
            let extra = if spur {
                0.003 * (std::f32::consts::TAU * 39000.0 * i as f32 / RATE as f32).sin()
            } else {
                noise[i]
            };
            low[i] + extra
        });
        assert!(!flagged(meter), "spur={spur}");
    }
}

#[test]
fn full_scale_peaks_must_coincide_with_the_distortion() {
    let mut samples = signal(WINDOW / 2, 1.0);
    let mut coefficients = [0.0; AAC_N];
    Mdct::shared().forward(&samples, &mut coefficients);
    assert!(edge::locate(&samples, &coefficients).is_some());
    // Keep exactly the same residual and peak count but break the alignment.
    samples.rotate_left(WINDOW / 4);
    assert!(edge::locate(&samples, &coefficients).is_none());
}

#[test]
fn a_native_gradual_filter_does_not_establish_a_sharp_edge() {
    // Six cascaded two-sample moving averages have a smooth cos^6 response.
    let mut samples = signal(WINDOW, 0.5);
    for _ in 0..6 {
        let mut previous = samples[WINDOW - 1];
        for sample in &mut samples {
            let current = *sample;
            *sample = 0.5 * (current + previous);
            previous = current;
        }
    }
    let mut meter = analyzer(1);
    push(&mut meter, 4, |i| samples[i]);
    assert!(!flagged(meter));
}
