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
        "Integrated",
        "True peak",
        "Clipped samples",
        "Possible clicks",
    ] {
        assert_eq!(value(&tables, label).value, MISSING, "{label}");
    }
    assert!(tables.iter().flat_map(|t| &t.rows).all(|row| !row.bad));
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
