//! Selection correctness against independently encoded PCM fixtures.
use flaccompagnon_core::{analyze_file_selected, AnalysisSelection, FlacMd5Status, ScanOptions};
use flacenc::component::BitRepr;
use flacenc::error::Verify;

fn encoded_flac() -> Vec<u8> {
    let mut config = flacenc::config::Encoder::default();
    config.multithread = false;
    let config = config.into_verified().expect("encoder settings");
    let samples = [123, -456, 789, -901].repeat(4096);
    let source = flacenc::source::MemSource::from_samples(&samples, 2, 16, 44_100);
    let stream =
        flacenc::encode_with_fixed_block_size(&config, source, config.block_size).expect("encode");
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).expect("serialize");
    sink.as_slice().to_vec()
}

#[test]
fn combining_md5_bit_depth_and_stereo_leaves_unrequested_results_unmeasured() {
    let dir = tempfile::tempdir().expect("directory");
    let path = dir.path().join("track.flac");
    std::fs::write(&path, encoded_flac()).expect("fixture");
    let selection =
        AnalysisSelection::from_names(["flac-md5", "bit-depth", "stereo"]).expect("names");
    let file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    assert_eq!(file.flac_md5, Some(FlacMd5Status::Match));
    assert_eq!(file.real_bit_depth, Some(16));
    assert!(file.fake_stereo.is_some() && file.stereo_balance.is_some());
    assert_eq!(file.samples_per_channel, Some(8192));
    assert!(file.pcm_range.is_none());
    assert!(file.stereo_side_mid.is_some());
    assert!(file.stereo_mid_side_energy.is_some());
    assert!(file.integrated_lufs.is_none() && file.cutoff_hz.is_none());
    assert!(file.file_md5.is_none() && file.file_crc32.is_none());
    assert!(file.phase_correlation.is_none() && file.local_phase.is_none());
    assert!(file.high_frequency_stereo.is_none() && file.discontinuities.is_none());
    assert!(file.dc_offset.is_none() && file.dr_db.is_none() && file.badge.is_none());
    assert_eq!(file.detections.summary, "Not analyzed");
    assert!(file.covers_selection(selection));
    assert!(!file.covers_selection(AnalysisSelection::all()));
    let mut projected = file;
    projected.restrict_to(AnalysisSelection::all());
    assert!(!projected.covers_selection(AnalysisSelection::all()));
    assert!(projected.covers_selection(selection));
}

#[test]
fn noise_floor_only_decodes_the_audio_and_retains_unavailable_evidence() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("short.flac");
    std::fs::write(&path, encoded_flac()).unwrap();
    let selection = AnalysisSelection::from_names(["noise-floor"]).unwrap();
    let mut file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    assert_eq!(file.samples_per_channel, Some(8192));
    assert_eq!(file.analyses_run.as_deref().unwrap(), ["noise-floor"]);
    let noise = file.noise_floor.unwrap();
    assert_eq!(noise.complete_windows, 0);
    assert!(noise.estimate_dbfs.is_none());
    file.restrict_to(AnalysisSelection::from_names(["fingerprints"]).unwrap());
    assert!(file.noise_floor.is_none());
}

#[test]
fn fingerprints_alone_do_not_decode_malformed_audio() {
    let dir = tempfile::tempdir().expect("directory");
    let path = dir.path().join("not-audio.flac");
    std::fs::write(&path, b"abc").expect("fixture");
    let selection = AnalysisSelection::from_names(["fingerprints"]).expect("name");
    let file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    assert_eq!(
        file.file_md5.as_deref(),
        Some("900150983cd24fb0d6963f7d28e17f72")
    );
    assert_eq!(file.file_crc32.as_deref(), Some("352441c2"));
    assert!(file.flac_md5.is_none());
    assert!(file.cutoff_hz.is_none());
    assert_eq!(file.detections.summary, "Not analyzed");
}

#[test]
fn fingerprints_alone_still_report_unreadable_files() {
    let dir = tempfile::tempdir().expect("directory");
    let selection = AnalysisSelection::from_names(["fingerprints"]).expect("name");
    let file = analyze_file_selected(
        &dir.path().join("missing.flac"),
        &ScanOptions::default(),
        selection,
    );
    assert!(file.error.is_some());
    assert!(file.file_md5.is_none() && file.file_crc32.is_none());
}

#[test]
fn authenticity_dependencies_are_not_reported_as_extra_requested_measurements() {
    let dir = tempfile::tempdir().expect("directory");
    let path = dir.path().join("track.flac");
    std::fs::write(&path, encoded_flac()).expect("fixture");
    let selection = AnalysisSelection::from_names(["authenticity"]).expect("name");
    let file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    assert!(file.flac_md5.is_none() && file.real_bit_depth.is_none() && file.cutoff_hz.is_none());
    assert!(file.spectral_rolloff_85_hz.is_none());
    assert_eq!(file.analyses_run, Some(vec!["authenticity".into()]));
    assert_ne!(file.detections.summary, "Not analyzed");
}

#[test]
fn spectral_rolloff_is_reported_for_a_spectrum_scan() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("track.flac");
    std::fs::write(&path, encoded_flac()).unwrap();
    let selection = AnalysisSelection::from_names(["spectrum"]).unwrap();
    let file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    assert!(file
        .spectral_rolloff_85_hz
        .is_some_and(|hz| (0.0..=22_050.0).contains(&hz)));
    assert!(file.phase_correlation.is_none());
    assert!(file.stereo_mid_side_energy.is_none());
}

#[test]
fn dynamics_alone_reports_whole_track_levels_on_short_flac_without_clipping() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("short.flac");
    std::fs::write(&path, encoded_flac()).unwrap();
    let selection = AnalysisSelection::from_names(["dynamics"]).unwrap();
    let mut file = analyze_file_selected(&path, &ScanOptions::default(), selection);
    assert!(file.error.is_none());
    let rms = ((123f64.powi(2) + 456f64.powi(2) + 789f64.powi(2) + 901f64.powi(2)) / 4.0).sqrt();
    assert!((file.rms_dbfs.unwrap() as f64 - 20.0 * (rms / 32768.0).log10()).abs() < 0.0001);
    assert!((file.crest_factor_db.unwrap() as f64 - 20.0 * (901.0 / rms).log10()).abs() < 0.0001);
    assert!(file.dr_db.is_none() && file.clipping.peak_dbfs.is_infinite());
    file.restrict_to(AnalysisSelection::from_names(["phase"]).unwrap());
    assert!(file.rms_dbfs.is_none() && file.crest_factor_db.is_none());
}
