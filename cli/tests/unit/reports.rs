use super::*;

#[test]
fn legacy_mp3_cache_is_refreshed_only_when_spectrum_is_requested() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../core/tests/fixtures/lossy-bandwidth/full-320.mp3");
    let file = core::analyze_file(&path, &core::ScanOptions::default());
    assert!(file.error.is_none());
    assert!(file.lossy_bandwidth_hint.is_none());
    let report = core::folder_report(path.parent().unwrap(), vec![file]);
    let saved = core::report::build_json(&report).unwrap();
    let current = core::report::parse_json(&saved).unwrap().files.remove(0);
    let full = Args::default();
    assert!(matches_requested(&current, &path, &full));

    let legacy_json = saved
        .lines()
        .filter(|line| {
            !line
                .trim_start()
                .starts_with("\"lossy_bandwidth_checked\":")
        })
        .collect::<Vec<_>>()
        .join("\n");
    let legacy = core::report::parse_json(&legacy_json)
        .unwrap()
        .files
        .remove(0);
    assert!(!matches_requested(&legacy, &path, &full));
    let loudness = Args {
        analyses: vec!["loudness".into()],
        ..Args::default()
    };
    assert!(matches_requested(&legacy, &path, &loudness));
}

#[test]
fn a_seconds_only_report_cannot_supply_a_cached_cli_analysis() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../core/tests/fixtures/lossy-bandwidth/full-320.mp3");
    let mut file = core::analyze_file(&path, &core::ScanOptions::default());
    let args = Args::default();
    assert!(matches_requested(&file, &path, &args));

    file.modified_subsec_nanos = None;
    assert!(!matches_requested(&file, &path, &args));
}

#[test]
fn legacy_wavpack_float_and_multichannel_alac_results_are_not_automatically_reused() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("source.audio");
    std::fs::write(&path, b"retained input").unwrap();
    let mut file = core::analyze_file(&path, &core::ScanOptions::default());
    file.error = None;
    file.decoder_provenance = None;
    let args = Args::default();
    file.format = "WavPack".into();
    file.codec = Some("WavPack".into());
    file.channels = 2;
    file.declared_bits = None;
    assert!(!matches_requested(&file, &path, &args));
    file.decoder_provenance = Some(core::provenance::DECODER_PROVENANCE.into());
    assert!(matches_requested(&file, &path, &args));
    file.decoder_provenance = None;
    file.format = "ALAC/MP4".into();
    file.codec = Some("ALAC".into());
    file.channels = 6;
    file.declared_bits = Some(24);
    assert!(!matches_requested(&file, &path, &args));
    file.decoder_provenance = Some(core::provenance::DECODER_PROVENANCE.into());
    assert!(matches_requested(&file, &path, &args));
    file.decoder_provenance = None;
    assert_eq!(std::fs::read(path).unwrap(), b"retained input");
}
