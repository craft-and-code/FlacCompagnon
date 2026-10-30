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

// Keep the original track/bypass cases against the same production admission path.
fn prepare(
    path: &Path,
    options: &OutputSettings,
) -> Result<Option<(PlaybackProfile, SourceGain)>, String> {
    super::prepare(
        path,
        options,
        &mut aede_audio::loudness::ProgrammeCache::default(),
        || Ok(()),
    )
    .map(|prepared| prepared.map(|value| (value.profile, value.source)))
}

#[test]
fn album_preview_shares_one_measured_gain_and_invalidates_on_any_changed_member() {
    let temporary = tempfile::tempdir().unwrap();
    let loud = temporary.path().join("loud.wav");
    let quiet = temporary.path().join("quiet.wav");
    for (path, amplitude) in [(&loud, 0.5), (&quiet, 0.05)] {
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 48000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut writer = hound::WavWriter::create(path, spec).unwrap();
        for frame in 0..96000 {
            writer
                .write_sample(
                    amplitude * (std::f32::consts::TAU * 1000. * frame as f32 / 48000.).sin(),
                )
                .unwrap();
        }
        writer.finalize().unwrap();
    }
    let original = std::fs::read(&loud).unwrap();
    let profile = PlaybackProfile {
        normalize: Normalization::Album,
        ..PlaybackProfile::neutral()
    };
    let options = OutputSettings {
        profile_json: Some(profile.document().unwrap().to_string()),
        album_programme: vec![loud.clone(), quiet.clone()],
        ..Default::default()
    };
    let mut cache = aede_audio::loudness::ProgrammeCache::default();
    let first = super::prepare(&loud, &options, &mut cache, || Ok(()))
        .unwrap()
        .unwrap();
    let second = super::prepare(&quiet, &options, &mut cache, || Ok(()))
        .unwrap()
        .unwrap();
    assert_eq!(first.source, second.source);
    assert!(std::sync::Arc::ptr_eq(
        first.programme.as_ref().unwrap(),
        second.programme.as_ref().unwrap()
    ));
    assert_eq!(std::fs::read(&loud).unwrap(), original);
    assert!(super::prepare(Path::new("unselected.wav"), &options, &mut cache, || Ok(())).is_err());
    assert!(super::prepare(&loud, &options, &mut cache, || Err("retired".into())).is_err());
    #[cfg(unix)]
    {
        let modified = std::fs::metadata(&quiet).unwrap().modified().unwrap();
        std::fs::copy(&loud, &quiet).unwrap();
        std::fs::OpenOptions::new()
            .write(true)
            .open(&quiet)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(modified))
            .unwrap();
        assert!(first
            .programme
            .as_ref()
            .unwrap()
            .check_current(|| Ok(()))
            .is_err());
        let refreshed = super::prepare(&loud, &options, &mut cache, || Ok(()))
            .unwrap()
            .unwrap();
        assert_ne!(refreshed.source, first.source);
        assert!(!std::sync::Arc::ptr_eq(
            first.programme.as_ref().unwrap(),
            refreshed.programme.as_ref().unwrap()
        ));
    }
    std::fs::write(&quiet, b"changed source").unwrap();
    assert!(first.programme.unwrap().check_current(|| Ok(())).is_err());
    assert!(super::prepare(&loud, &options, &mut cache, || Ok(())).is_err());
}
