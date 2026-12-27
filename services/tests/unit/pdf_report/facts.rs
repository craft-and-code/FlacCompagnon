use super::*;
use flaccompagnon_core::{analyze_file, ScanOptions};
use std::path::Path;

/// The analysis of an unreadable file: every measurement is absent.
fn empty() -> FileAnalysis {
    let mut file = analyze_file(Path::new("/no/such/file.flac"), &ScanOptions::default());
    file.error = None;
    file
}

fn value<'a>(tables: &'a [Table; 4], label: &str) -> &'a Row {
    tables
        .iter()
        .flat_map(|table| &table.rows)
        .find(|row| row.label == label)
        .unwrap()
}

#[test]
fn absent_measurements_are_never_shown_as_results() {
    let mut file = empty();
    file.analyses_run = Some(Vec::new());
    let tables = tables(&file);
    assert_eq!(value(&tables, "AAC or MP3 source").value, "Not checked");
    assert_eq!(value(&tables, "Upsampling").value, "Not checked");
    assert_eq!(value(&tables, "Bandwidth for bitrate").value, "Not checked");
    for label in [
        "Cutoff",
        "Spectral rolloff (85%)",
        "Integrated",
        "Track RMS",
        "Crest factor",
        "True peak",
        "Clipped samples",
        "Possible clicks",
    ] {
        assert_eq!(value(&tables, label).value, MISSING, "{label}");
    }
    assert!(tables.iter().flat_map(|t| &t.rows).all(|row| !row.bad));
}

#[test]
fn pdf_does_not_highlight_unrequested_discontinuities() {
    use flaccompagnon_core::analysis::discontinuities::{DiscontinuityAnalysis, EventSummary};

    let mut file = empty();
    file.analyses_run = Some(vec!["clicks".into()]);
    file.discontinuities = Some(DiscontinuityAnalysis {
        clicks: EventSummary::default(),
        dropouts: EventSummary {
            count: 2,
            events: Vec::new(),
        },
    });
    let report = tables(&file);
    assert_eq!(value(&report, "Possible clicks").value, "0");
    let skipped = value(&report, "Possible dropouts");
    assert_eq!(skipped.value, MISSING);
    assert!(!skipped.bad);
}

#[test]
fn pdf_distinguishes_unmeasured_clipping_from_a_measured_zero() {
    use flaccompagnon_core::types::PcmRange;

    let assert_clipping = |file: &FileAnalysis, count: &str, peak: &str, warning: bool| {
        let report = tables(file);
        let clipped = value(&report, "Clipped samples");
        assert_eq!((clipped.value.as_str(), clipped.bad), (count, warning));
        assert_eq!(value(&report, "True peak").value, peak);
    };

    let mut file = empty();
    file.analyses_run = Some(vec!["clipping".into()]);
    assert_clipping(&file, MISSING, MISSING, false);

    // Zero from decoded PCM, even when authenticity was not requested.
    file.pcm_range = Some(PcmRange { min: 0.0, max: 0.0 });
    assert_clipping(&file, "0", MISSING, false);

    // An older report can retain its clipping data without PCM extrema.
    file.pcm_range = None;
    file.clipping.peak = 1.0;
    file.clipping.clipped_samples = 3;
    file.clipping.clipped = true;
    file.clipping.true_peak_dbtp = 0.5;
    assert_clipping(&file, "3", "0.5 dBTP", true);

    file.error = Some("Cannot decode audio".into());
    assert_clipping(&file, MISSING, MISSING, false);
    file.error = None;
    file.analyses_run = Some(vec!["spectrum".into()]);
    assert_clipping(&file, MISSING, MISSING, false);
    file.analyses_run = None;
    file.badge = Some("DSD64 (unverified)".into());
    assert_clipping(&file, MISSING, MISSING, false);
}

#[test]
fn pdf_bandwidth_stays_unchecked_when_the_codec_is_known_but_the_spectrum_is_missing() {
    use flaccompagnon_core::analysis::bitrate_estimate::BitrateEstimate;
    use flaccompagnon_core::analysis::lossy::BandwidthHint;

    let mut file = empty();
    file.format = "MP3".into();
    file.codec = Some("MP3".into());
    file.detections.lossy = true;
    file.analyses_run = Some(vec!["spectrum".into()]);
    file.lossy_bandwidth_checked = true;

    let expect = |file: &FileAnalysis, label: &str, warning: bool| {
        let report = tables(file);
        let row = value(&report, "Bandwidth for bitrate");
        assert_eq!((row.value.as_str(), row.bad), (label, warning));
    };
    expect(&file, "Not checked", false);
    file.cutoff_hz = Some(0.0);
    expect(&file, "Not checked", false);

    file.cutoff_hz = Some(20_000.0);
    file.bitrate_estimate = Some(BitrateEstimate {
        kbps: 320,
        basis: EstimateBasis::Untested,
        lowpass_hz: None,
    });
    expect(&file, "Not checked", false);
    file.bitrate_estimate.as_mut().unwrap().basis = EstimateBasis::Consistent;
    expect(&file, "Normal", false);

    let mut vorbis = file.clone();
    vorbis.format = "OGG".into();
    vorbis.codec = Some("Vorbis".into());
    vorbis.lossy_bandwidth_checked = false;
    expect(&vorbis, "Normal", false);

    file.cutoff_hz = Some(16_000.0);
    file.bitrate_estimate = Some(BitrateEstimate {
        kbps: 128,
        basis: EstimateBasis::Lower,
        lowpass_hz: Some(16_000.0),
    });
    expect(&file, "Narrow", true);
    file.cutoff_hz = None;
    file.bitrate_estimate = None;
    file.lossy_bandwidth_hint = Some(BandwidthHint {
        audio_bitrate_kbps: 320,
        cutoff_hz: 16_000.0,
    });
    expect(&file, "Narrow", true);
    file.analyses_run = Some(vec!["clipping".into()]);
    expect(&file, "Not checked", false);
}

#[test]
fn ogg_flac_without_a_verification_result_still_has_flac_integrity() {
    let mut file = empty();
    file.format = "OGG".into();
    file.codec = Some("FLAC".into());
    file.flac_md5 = None;
    assert_eq!(value(&tables(&file), "FLAC MD5").value, "Not checked");
    file.codec = Some("Vorbis".into());
    assert_eq!(value(&tables(&file), "FLAC MD5").value, "Not a FLAC file");
}

#[test]
fn spectral_rolloff_keeps_its_label_and_units_on_the_track_page() {
    let mut file = empty();
    file.spectral_rolloff_85_hz = Some(2_500.0);
    let tables = tables(&file);
    let row = value(&tables, "Spectral rolloff (85%)");
    assert_eq!(row.value, "2.50 kHz");
    assert!(!row.bad);
}

#[test]
fn digital_silence_stays_visible_alongside_an_unrelated_warning() {
    let mut file = empty();
    file.detections.summary = flaccompagnon_core::Detections::DIGITAL_SILENCE.into();
    file.declared_bits = Some(24);
    file.flac_md5 = Some(FlacMd5Status::Mismatch);
    let tables = tables(&file);
    assert_eq!(value(&tables, "Bit depth").value, "24-bit");
    let depth = value(&tables, "Effective bits");
    assert_eq!(depth.value, format!("{MISSING} (Digital silence)"));
    assert!(!depth.bad);
    assert_eq!(value(&tables, "Upsampling").value, "Not checked");
    assert!(value(&tables, "FLAC MD5").bad);
}

#[test]
fn estimated_precision_is_marked_on_both_pdf_pages() {
    use flaccompagnon_core::analysis::bitdepth::{BitDepthEvidence, BitDepthMethod};
    let mut file = empty();
    file.real_bit_depth = Some(16);
    file.declared_bits = Some(24);
    file.bit_depth_evidence = Some(BitDepthEvidence {
        stored_bits: 24,
        method: BitDepthMethod::NarrowGrid,
    });
    assert_eq!(bits(&file, "/"), "≈16/24");
    assert_eq!(value(&tables(&file), "Effective bits").value, "≈16 of 24");
}

#[test]
fn the_measurement_behind_a_warning_is_marked() {
    let mut file = empty();
    file.detections.transcoding = true;
    file.detections.upscaling = true;
    file.declared_bits = Some(24);
    file.real_bit_depth = Some(16);
    file.fake_stereo = Some(true);
    file.flac_md5 = Some(FlacMd5Status::Mismatch);
    let tables = tables(&file);
    let bits = value(&tables, "Effective bits");
    assert_eq!((bits.value.as_str(), bits.bad), ("16 of 24", true));
    assert!(value(&tables, "AAC or MP3 source").bad);
    assert!(value(&tables, "Same signal L and R").bad);
    assert!(value(&tables, "FLAC MD5").bad);
    assert!(!value(&tables, "Upsampling").bad);
}

#[test]
fn a_codec_is_named_only_when_the_container_leaves_it_open() {
    let mut file = empty();
    file.format = "MP4".into();
    file.codec = Some("ALAC".into());
    assert_eq!(format_name(&file), "MP4 (ALAC)");
    file.format = "ALAC/MP4".into();
    assert_eq!(format_name(&file), "ALAC/MP4");
    file.format = "WAV".into();
    file.codec = Some("PCM".into());
    assert_eq!(format_name(&file), "WAV");
}

#[test]
fn whole_track_levels_keep_units_and_zero_crest_on_the_track_page() {
    let mut file = empty();
    file.rms_dbfs = Some(-6.02);
    file.crest_factor_db = Some(0.0);
    let tables = tables(&file);
    assert_eq!(value(&tables, "Track RMS").value, "−6.02 dBFS");
    assert_eq!(value(&tables, "Crest factor").value, "0.00 dB");
}

#[test]
fn the_pdf_keeps_mp3_when_aac_is_uncertain() {
    use flaccompagnon_core::transcode::{AacConfidence, Signatures};
    let mut file = empty();
    file.detections =
        flaccompagnon_core::Detections::from_findings(false, false, true, "Both".into());
    file.detections.transcode_signatures = Some(Signatures {
        mp3: true,
        aac: Some(AacConfidence::Uncertain),
    });
    let report = tables(&file);
    let source = value(&report, "AAC or MP3 source");
    assert_eq!(source.value, "MP3 + AAC (uncertain)");
    assert!(source.bad);
}
