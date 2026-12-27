use super::*;

#[test]
fn only_the_three_tabulated_rates_are_supported() {
    assert_eq!(supported_rate_khz(44_100), Some(44));
    assert_eq!(supported_rate_khz(48_000), Some(48));
    assert_eq!(supported_rate_khz(32_000), Some(32));
    // Hi-res: a band limit here is upsampling, not a lossy source.
    assert_eq!(supported_rate_khz(96_000), None);
    assert_eq!(supported_rate_khz(88_200), None);
    // Odd rates from games or old hardware have no tabulated bands.
    assert_eq!(supported_rate_khz(22_050), None);
    assert_eq!(supported_rate_khz(0), None);
}

#[test]
fn contrast_removes_a_tonal_mono_mp3_alert_without_changing_aac() {
    // This PCM came from a sine function, with no lossy encoder involved.
    let tone = (0..70_560)
        .map(|n| {
            let t = n as f64 / 44_100.0;
            (0.5 * (std::f64::consts::TAU * 997.0 * t).sin() * 8_388_608.0).round() / 8_388_608.0
        })
        .collect();
    let aac = AacParams::default();
    let mp3 = Mp3Params::default();
    let result = search(&[tone], 44_100, Some(24), &aac, &mp3, &|| false).unwrap();
    let mp3_evidence = result.mp3.unwrap();
    assert!(mp3_evidence.likelihood > mp3.significance);
    assert!(!mp3_evidence.detected, "{mp3_evidence:?}");
    assert!(result.aac.unwrap().detected);
    assert_eq!(result.aac_confidence, Some(AacConfidence::Unverified));
}
