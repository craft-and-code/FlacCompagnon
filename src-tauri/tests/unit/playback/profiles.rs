use super::super::options::{OutputMode, OutputSettings};
use super::*;
#[test]
fn opaque_profiles_validate_without_opening_audio_and_keep_neutral_defaults() {
    let text = profile_document(None).unwrap();
    let profile = PlaybackProfile::from_json(&text).unwrap();
    assert_eq!(profile, PlaybackProfile::neutral());
    assert!(profile_document(Some("{bad}")).is_err());
    let options = OutputSettings {
        profile_json: Some(text),
        ..Default::default()
    };
    assert!(prepare(Path::new("missing.flac"), &options)
        .unwrap()
        .is_some());
}
#[test]
fn missing_loudness_does_not_silently_disable_normalization_or_substitute_track_for_album() {
    for normalize in [Normalization::Track, Normalization::Album] {
        let profile = PlaybackProfile {
            normalize,
            ..PlaybackProfile::neutral()
        };
        let options = OutputSettings {
            profile_json: Some(profile.document().unwrap().to_string()),
            ..Default::default()
        };
        assert!(prepare(Path::new("missing.flac"), &options).is_err());
    }
}
#[test]
fn original_bits_reject_pcm_profiles_before_a_device_opens() {
    let profile = PlaybackProfile {
        bass: 3.,
        ..PlaybackProfile::neutral()
    };
    let options = OutputSettings {
        mode: OutputMode::Dop,
        profile_json: Some(profile.document().unwrap().to_string()),
        ..Default::default()
    };
    assert!(prepare(Path::new("missing.dsf"), &options).is_err());
}

#[test]
fn current_analysis_admits_track_gain_but_partial_or_changed_sources_do_not() {
    let path = std::env::temp_dir().join(format!("fc-profile-evidence-{}", std::process::id()));
    std::fs::write(&path, b"source").unwrap();
    let metadata = std::fs::metadata(&path).unwrap();
    let analysis = PreviewAnalysis {
        path: path.to_str().unwrap().into(),
        size_bytes: metadata.len(),
        modified_unix: Some(
            metadata
                .modified()
                .unwrap()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_secs() as i64,
        ),
        format: "WAV".into(),
        codec: None,
        channels: 2,
        bits_per_sample: Some(16),
        decoder_provenance: None,
        analyses_run: None,
        track_lufs: Some(-24.),
        peak: Some(0.1),
    };
    let profile = PlaybackProfile {
        normalize: Normalization::Track,
        ..PlaybackProfile::neutral()
    };
    let mut options = OutputSettings {
        profile_json: Some(profile.document().unwrap().to_string()),
        analysis: Some(Box::new(analysis)),
        ..Default::default()
    };
    let (_, source) = prepare(&path, &options).unwrap().unwrap();
    assert_eq!(
        source,
        SourceGain::Unprocessed {
            gain_db: 6.,
            peak: Some(0.1)
        }
    );
    options.analysis.as_mut().unwrap().analyses_run = Some(vec!["spectrum".into()]);
    assert!(prepare(&path, &options).is_err());
    options.profile_json = Some(PlaybackProfile::neutral().document().unwrap().to_string());
    let (_, source) = prepare(&path, &options).unwrap().unwrap();
    assert_eq!(
        source,
        SourceGain::Unprocessed {
            gain_db: 0.,
            peak: None
        }
    );
    options.analysis.as_mut().unwrap().analyses_run = None;
    options.profile_json = Some(profile.document().unwrap().to_string());
    std::fs::write(&path, b"changed source").unwrap();
    assert!(prepare(&path, &options).is_err());
    std::fs::remove_file(path).unwrap();
}
