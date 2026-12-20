use super::*;

fn bound(codec: &str, cutoff_hz: f64) -> SourceBound {
    estimate(codec, 44_100, 2, Some(cutoff_hz), None)
        .unwrap()
        .bound
}

#[test]
fn each_lame_reference_cutoff_maps_back_to_its_own_bitrate() {
    // 96/112 and 224/256 are closer than the match margin, so each pair
    // reads as its higher member.
    for &(kbps, hz) in MP3_REFERENCES {
        let expected = match kbps {
            96 => 112,
            224 => 256,
            _ => kbps,
        };
        assert_eq!(
            bound("MP3", hz.unwrap()),
            SourceBound::AtMost(expected),
            "{kbps}"
        );
    }
}

#[test]
fn the_aac_bound_holds_for_both_reference_encoders() {
    // Apple AAC 128 keeps 18.7 kHz, FFmpeg 160 keeps 19.2 kHz: a cutoff
    // between them must not claim less than 128.
    assert_eq!(bound("AAC", 16_618.0), SourceBound::AtMost(128));
    assert_eq!(bound("AAC", 18_659.0), SourceBound::AtMost(128));
    assert_eq!(bound("AAC", 19_240.0), SourceBound::AtMost(160));
    assert_eq!(bound("AAC", 19_762.0), SourceBound::AtMost(192));
    assert_eq!(bound("AAC", 21_000.0), SourceBound::AtLeast(192));
}

#[test]
fn full_band_says_nothing_about_the_bitrate() {
    assert_eq!(bound("MP3", 22_050.0), SourceBound::FullBand);
    assert_eq!(bound("AAC", 21_800.0), SourceBound::FullBand);
    assert_eq!(bound("MP3", 21_000.0), SourceBound::AtLeast(320));
}

#[test]
fn a_cutoff_below_every_reference_is_at_most_the_lowest_one() {
    assert_eq!(bound("MP3", 11_000.0), SourceBound::AtMost(96));
}

#[test]
fn a_320_kbps_stream_with_a_192_kbps_bandwidth_is_inflated() {
    let fake = estimate("MP3", 44_100, 2, Some(18_906.0), Some(320)).unwrap();
    assert_eq!(fake.bound, SourceBound::AtMost(192));
    assert!(fake.inflated);
    let genuine = estimate("MP3", 44_100, 2, Some(20_284.0), Some(320)).unwrap();
    assert!(!genuine.inflated);
    // LAME 224 shares 256's lowpass: not inflated.
    let cbr224 = estimate("MP3", 44_100, 2, Some(19_606.0), Some(224)).unwrap();
    assert!(!cbr224.inflated);
}

#[test]
fn profiles_the_references_do_not_cover_get_no_estimate() {
    assert!(estimate("Opus", 44_100, 2, Some(20_000.0), Some(128)).is_none());
    assert!(estimate("MP3", 96_000, 2, Some(20_000.0), None).is_none());
    assert!(estimate("MP3", 44_100, 1, Some(16_000.0), None).is_none());
    assert!(estimate("MP3", 44_100, 2, None, None).is_none());
    assert!(estimate("MP3", 44_100, 2, Some(f64::NAN), None).is_none());
}

#[test]
fn either_codec_takes_the_looser_bound_of_both_families() {
    // 16.9 kHz is LAME 128 but also below Apple AAC 128 (18.7 kHz).
    assert_eq!(bound("MP3 or AAC", 16_900.0), SourceBound::AtMost(128));
    // 19.3 kHz: AAC alone says at most 160, but LAME 192 cuts at 18.9.
    assert_eq!(bound("AAC", 19_300.0), SourceBound::AtMost(160));
    assert_eq!(bound("MP3 or AAC", 19_300.0), SourceBound::AtMost(192));
    assert_eq!(bound("MP3 or AAC", 20_400.0), SourceBound::AtMost(320));
}
