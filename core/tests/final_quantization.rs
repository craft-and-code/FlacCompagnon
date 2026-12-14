//! Device-free conformance for the same SDK conversion used by native preview.
use aede_audio::{
    device_samples::DeviceSample,
    dsp::{OutputQuantizer, QuantizationMode},
};
#[test]
fn preview_integer_words_follow_the_shared_final_policy() {
    let source = [0.25, -0.25, 0.25 / 32768., 0.];
    let mut q = OutputQuantizer::default();
    assert_eq!(i16::from_pcm(source[0], &mut q), 8192);
    assert_eq!(i16::from_pcm(source[1], &mut q), -8192);
    assert_eq!(q.stats().quantized_samples, 0);
    q.set_mode(QuantizationMode::Tpdf);
    let n = 30000;
    let mean = (0..n)
        .map(|_| f64::from(i16::from_pcm(source[2], &mut q)))
        .sum::<f64>()
        / f64::from(n);
    assert!((mean - 0.25).abs() < 0.02);
    let before = q.stats();
    assert_eq!(i16::from_pcm(0., &mut q), 0);
    assert_eq!(q.stats(), before);
}
#[test]
fn preview_float_and_integer_paths_keep_their_separate_contracts() {
    let mut q = OutputQuantizer::new(QuantizationMode::Tpdf);
    for value in [-1., -0., 0.125, 0.125 + f64::EPSILON, 1.] {
        assert_eq!(
            f32::from_pcm(value, &mut q).to_bits(),
            (value as f32).to_bits()
        );
        assert_eq!(f64::from_pcm(value, &mut q).to_bits(), value.to_bits());
    }
    assert_eq!(q.stats().quantized_samples, 0);
    assert_eq!(i16::from_pcm(1., &mut q), i16::MAX);
    assert_eq!(i16::from_pcm(-1., &mut q), i16::MIN);
}

#[test]
fn preview_wide_integer_conversion_keeps_dither_beside_large_pcm_words() {
    let mut q = OutputQuantizer::new(QuantizationMode::Tpdf);
    let mut changed = 0;
    let centre = 1_i128 << 60;
    for _ in 0..20000 {
        let delta = i128::from(i64::from_pcm(0.125, &mut q)) - centre;
        assert!((-1..=1).contains(&delta));
        changed += usize::from(delta != 0);
    }
    assert!(
        (4000..6000).contains(&changed),
        "changed samples: {changed}"
    );
}
