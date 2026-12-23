//! Ground truth for the transcoding verdict: PCM synthesized here, which no
//! codec ever touched, and audio known to have come out of an AAC encoder.
use std::f64::consts::TAU;
use std::path::Path;

use flaccompagnon_core::decode::decode_to_pcm;
use flaccompagnon_core::transcode::{aac, mp3, AacParams, Mp3Params, TranscodeEvidence};

const SECONDS: f64 = 1.6;

/// Render `wave` and round it to `bits`, as a lossless export would.
fn pcm(rate: u32, bits: i32, wave: impl Fn(f64) -> f64) -> Vec<f64> {
    let full = 2f64.powi(bits - 1);
    (0..(SECONDS * f64::from(rate)) as usize)
        .map(|n| (wave(n as f64 / f64::from(rate)) * full).round() / full)
        .collect()
}

fn both(channels: &[Vec<f64>], rate: u32) -> [TranscodeEvidence; 2] {
    [
        aac::detect(channels, rate, &AacParams::default(), &|| false).expect("AAC"),
        mp3::detect(channels, rate, &Mp3Params::default(), &|| false).expect("MP3"),
    ]
}

/// Synthesizer pads that differed only in key used to receive different
/// verdicts, because their partials raise the score at every alignment.
#[test]
fn lossless_synth_pads_are_not_flagged_in_any_key() {
    for root in [110.0, 116.54, 130.81] {
        // Detuned partials up to about 1 kHz, a dark pad like the reported ones.
        let voice = |detune: f64| {
            move |t: f64| {
                [1.0, 1.5, 2.0, 3.0, 4.0, 6.0, 8.0]
                    .iter()
                    .enumerate()
                    .map(|(i, k)| {
                        let spread = 1.0 + detune * (i as f64 + 1.0) * 1e-3;
                        0.12 / (i as f64 + 1.0) * (TAU * root * k * spread * t).sin()
                    })
                    .sum()
            }
        };
        let channels = [pcm(44_100, 16, voice(1.0)), pcm(44_100, 16, voice(-1.0))];
        for e in both(&channels, 44_100) {
            assert!(!e.detected, "{root} Hz: {e:?}");
        }
    }
}

/// These score far above the old thresholds of 0.0125 and 0.031.
#[test]
fn lossless_24_bit_tones_are_not_flagged() {
    for (rate, wave) in [
        (44_100, [(0.5, 997.0), (0.0, 0.0)]),
        (48_000, [(0.2, 997.0), (0.1, 3401.0)]),
        (44_100, [(0.5, 40.0), (0.0, 0.0)]),
    ] {
        let signal = pcm(rate, 24, |t| {
            wave.iter().map(|(a, f)| a * (TAU * f * t).sin()).sum()
        });
        for e in both(&[signal], rate) {
            assert!(e.likelihood > 0.031, "no longer the hard case: {e:?}");
            assert!(!e.detected, "{wave:?}: {e:?}");
        }
    }
}

/// FFmpeg's encoder uses Kaiser-Bessel-derived windows, which a sine-only
/// search cannot see. See the fixture's README for how it was made.
#[test]
fn ffmpeg_aac_is_recognized_after_decoding() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/transcoding/ffmpeg-pink-noise-96.aac");
    let decoded = decode_to_pcm(&path).expect("fixture decodes");
    let channels: Vec<Vec<f64>> = (0..decoded.channels)
        .map(|c| {
            let samples = decoded.samples.iter().skip(c).step_by(decoded.channels);
            // Through 16-bit PCM, as a fake lossless file would be.
            samples
                .map(|v| (f64::from(*v) * 32_768.0).round() / 32_768.0)
                .collect()
        })
        .collect();
    let e = aac::detect(
        &channels,
        decoded.sample_rate,
        &AacParams::default(),
        &|| false,
    )
    .expect("long enough");
    assert!(e.detected, "{e:?}");
}
