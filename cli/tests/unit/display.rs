use super::*;

#[test]
fn matching_flac_md5_is_displayed_as_ok_without_option_debug_syntax() {
    assert_eq!(flac_md5_label(Some(&FlacMd5Status::Match)), "OK");
}

#[test]
fn unavailable_flac_md5_is_explicit() {
    assert_eq!(flac_md5_label(None), "N/A");
}

#[test]
fn failed_flac_md5_checks_keep_the_core_verdict() {
    assert_eq!(flac_md5_label(Some(&FlacMd5Status::Mismatch)), "MISMATCH");
    assert_eq!(
        flac_md5_label(Some(&FlacMd5Status::Error("read failed".into()))),
        "check error: read failed"
    );
}

#[test]
fn clipping_text_distinguishes_unavailable_measurements_and_measured_silence() {
    use flaccompagnon_core::{analyze_file, types::PcmRange, ScanOptions};

    let mut file = analyze_file(
        std::path::Path::new("/no/such/flaccompagnon-audio.wav"),
        &ScanOptions::default(),
    );
    assert_eq!(clipping_text(&file), "unavailable");
    file.error = None;
    file.analyses_run = Some(vec!["clipping".into()]);
    assert_eq!(clipping_text(&file), "unavailable");
    file.pcm_range = Some(PcmRange { min: 0.0, max: 0.0 });
    assert_eq!(clipping_text(&file), "0 events, —, —");
}

#[test]
fn a_fake_320_prints_both_bitrates() {
    let fixture = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../core/tests/fixtures/lossy-bandwidth/limited-320.mp3"
    );
    let file = flaccompagnon_core::analyze_file(
        std::path::Path::new(fixture),
        &flaccompagnon_core::ScanOptions::default(),
    );
    let text = bitrate_text(&file).unwrap();
    assert!(text.starts_with("320 kbps, estimated "), "{text}");
    assert!(text.ends_with("(lower than the file claims)"), "{text}");
}
