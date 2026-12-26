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
