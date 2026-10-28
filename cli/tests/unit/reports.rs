use super::*;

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
