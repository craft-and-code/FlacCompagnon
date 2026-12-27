use super::*;

fn evidence(path: &Path, has_album_evidence: bool) -> ListedEvidence {
    let metadata = path.metadata().unwrap();
    let (seconds, nanos) = core::source_modified_time(&metadata).unwrap();
    let format = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default();
    ListedEvidence {
        size_bytes: metadata.len(),
        modified_unix: Some(seconds),
        modified_subsec_nanos: Some(nanos),
        analysis_failed: false,
        format: format.to_ascii_uppercase(),
        codec: None,
        channels: 2,
        declared_bits: Some(24),
        bit_depth_revision: Some(core::provenance::BIT_DEPTH_REVISION),
        signal_revision: Some(core::provenance::SIGNAL_REVISION),
        samples_per_channel: None,
        spectral_rolloff_85_hz: None,
        decoder_provenance: None,
        flac_md5: format
            .eq_ignore_ascii_case("FLAC")
            .then_some(FlacMd5Status::Match),
        file_md5: None,
        lossy_bandwidth_checked: false,
        has_album_evidence,
        analyses_run: None,
    }
}

#[test]
fn desktop_reuses_normalized_pcm_but_refreshes_integer_rows_missing_authenticity() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("source.wv");
    std::fs::write(&path, []).unwrap();
    let mut row = evidence(&path, false);
    row.codec = Some("WavPack".into());
    row.decoder_provenance = Some(core::provenance::DECODER_PROVENANCE.into());
    row.analyses_run = Some(
        AnalysisSelection::all()
            .names()
            .into_iter()
            .filter(|name| !matches!(name.as_str(), "authenticity" | "bit-depth" | "flac-md5"))
            .collect(),
    );
    row.declared_bits = None;
    assert!(row.can_reuse_analysis(&path, AnalysisSelection::all()));
    row.declared_bits = Some(24);
    assert!(!row.can_reuse_analysis(&path, AnalysisSelection::all()));
}

#[test]
fn desktop_verifies_previously_unchecked_flac_signatures_when_requested() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("wrapped.oga");
    std::fs::write(&path, []).unwrap();
    let mut row = evidence(&path, false);
    row.codec = Some("FLAC".into());
    let md5 = AnalysisSelection::from_names(["flac-md5"]).unwrap();
    let spectrum = AnalysisSelection::from_names(["spectrum"]).unwrap();
    for incomplete in [
        None,
        Some(FlacMd5Status::Present),
        Some(FlacMd5Status::Error("decode".into())),
    ] {
        row.flac_md5 = incomplete;
        assert!(!row.can_reuse_analysis(&path, md5));
        assert!(row.can_reuse_analysis(&path, spectrum));
    }
    for complete in [
        FlacMd5Status::Match,
        FlacMd5Status::NoSignature,
        FlacMd5Status::Mismatch,
    ] {
        row.flac_md5 = Some(complete);
        assert!(row.can_reuse_analysis(&path, md5));
    }
}

#[test]
fn legacy_24_bit_rows_require_a_new_depth_check_on_the_next_audio_scan() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let mut row = evidence(&track, false);
    row.bit_depth_revision = None;
    for kind in ["bit-depth", "authenticity"] {
        assert!(!row.can_reuse_analysis(&track, AnalysisSelection::from_names([kind]).unwrap()));
    }
    assert!(row.can_reuse_analysis(&track, AnalysisSelection::from_names(["loudness"]).unwrap()));
    row.declared_bits = Some(16);
    assert!(row.can_reuse_analysis(&track, AnalysisSelection::all()));
}

#[test]
fn rescanning_a_folder_only_schedules_files_missing_from_the_list() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("old.flac");
    let new = dir.path().join("new.flac");
    std::fs::write(&old, []).unwrap();
    std::fs::write(&new, []).unwrap();
    let targets = [dir.path().to_str().unwrap().to_string()];

    assert_eq!(
        analysis_paths(
            &targets,
            &HashMap::from([(old.clone(), evidence(&old, true))]),
            true,
            AnalysisSelection::all(),
            &|| false,
        )
        .unwrap(),
        (vec![new.clone()], 1)
    );
    assert_eq!(
        analysis_paths(
            &targets,
            &HashMap::from([
                (old.clone(), evidence(&old, true)),
                (new.clone(), evidence(&new, true))
            ]),
            true,
            AnalysisSelection::all(),
            &|| false,
        )
        .unwrap(),
        (vec![], 2)
    );
}

#[test]
fn cancelling_while_checking_existing_tracks_does_not_schedule_a_partial_scan() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let targets = [track.to_str().unwrap().to_string()];
    let listed = HashMap::from([(track.clone(), evidence(&track, true))]);
    let checks = std::cell::Cell::new(0);
    let callback = |stop| {
        checks.set(checks.get() + 1);
        checks.get() >= stop
    };
    assert!(core::gather_targets_cancellable(&targets, true, &|| callback(usize::MAX)).is_some());
    let first_existing_track = checks.replace(0) + 1;

    let plan = analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| {
        callback(first_existing_track)
    })
    .unwrap();
    assert_eq!(plan, (vec![], 0));
}

#[test]
fn desktop_reschedules_legacy_lossy_rows_without_repeating_a_completed_bandwidth_check() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.mp3");
    std::fs::write(&track, []).unwrap();
    let mut previous = evidence(&track, true);
    previous.codec = Some("MP3".into());
    let mut listed = HashMap::from([(track.clone(), previous)]);
    let targets = [track.to_str().unwrap().to_string()];

    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track.clone()], 0)
    );
    listed.get_mut(&track).unwrap().lossy_bandwidth_checked = true;
    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![], 1)
    );
}

#[test]
fn desktop_reanalyzes_an_unchanged_track_measured_with_a_superseded_decoder() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.wv");
    std::fs::write(&track, []).unwrap();
    let mut previous = evidence(&track, false);
    previous.format = "WavPack".into();
    previous.codec = Some("WavPack".into());
    previous.declared_bits = None;
    let mut listed = HashMap::from([(track.clone(), previous)]);
    let targets = [track.to_str().unwrap().to_string()];

    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track.clone()], 0)
    );
    listed.get_mut(&track).unwrap().decoder_provenance =
        Some(core::provenance::DECODER_PROVENANCE.into());
    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![], 1)
    );
}

#[test]
fn same_size_edit_within_one_second_is_scheduled_again() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, b"before").unwrap();
    let file = std::fs::File::options().write(true).open(&track).unwrap();
    let set_time = |nanos| {
        let time = std::time::UNIX_EPOCH + std::time::Duration::new(1_700_000_000, nanos);
        file.set_times(std::fs::FileTimes::new().set_modified(time))
            .unwrap();
    };
    set_time(100_000_000);
    let listed = HashMap::from([(track.clone(), evidence(&track, true))]);
    let targets = [dir.path().to_str().unwrap().to_string()];

    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![], 1)
    );

    std::fs::write(&track, b"edited").unwrap();
    set_time(200_000_000);
    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track], 0)
    );
}

#[test]
fn a_seconds_only_report_does_not_hide_a_same_size_edit_in_the_same_second() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    let write_at = |bytes: &[u8], nanos| {
        std::fs::write(&track, bytes).unwrap();
        let time = std::time::UNIX_EPOCH + std::time::Duration::new(1_700_000_000, nanos);
        std::fs::File::options()
            .write(true)
            .open(&track)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(time))
            .unwrap();
    };
    write_at(b"before", 100_000_000);
    let mut previous = evidence(&track, false);
    previous.modified_subsec_nanos = None;
    write_at(b"edited", 200_000_000);

    let targets = [track.to_str().unwrap().to_string()];
    let listed = HashMap::from([(track.clone(), previous)]);
    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track], 0)
    );
}

#[test]
fn desktop_import_measures_track_lufs_and_retires_only_the_changed_album_proof() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path().join("Album");
    let other_album = dir.path().join("Other");
    std::fs::create_dir(&album).unwrap();
    std::fs::create_dir(&other_album).unwrap();
    let first = album.join("01.mp3");
    let second = album.join("02.mp3");
    let other = other_album.join("01.mp3");
    let reference = include_bytes!("../../../../core/tests/fixtures/lossy-bandwidth/full-320.mp3");
    for path in [&first, &second, &other] {
        std::fs::write(path, reference).unwrap();
    }
    let track = analyze_track(
        &second,
        &ScanOptions::default(),
        AnalysisSelection::all(),
        &|| false,
    )
    .unwrap();
    assert!(track.integrated_lufs.is_some());
    assert!(track.album_loudness.is_none());
    let mut listed = HashMap::from([
        (first.clone(), evidence(&first, true)),
        (other.clone(), evidence(&other, true)),
    ]);

    assert!(invalidate_album_evidence(&[], &listed).is_empty());
    let refreshed = [track];
    let changed = changed_album_sources(&refreshed, &listed);
    assert_eq!(
        invalidate_album_evidence(&changed, &listed),
        HashMap::from([(first.to_str().unwrap().into(), None)])
    );
    listed.insert(second.clone(), evidence(&second, false));
    assert!(changed_album_sources(&refreshed, &listed).is_empty());
    listed.get_mut(&second).unwrap().file_md5 = Some("00000000000000000000000000000000".into());
    assert_eq!(
        changed_album_sources(&refreshed, &listed),
        [refreshed[0].path.clone()]
    );
    listed.get_mut(&second).unwrap().file_md5 = None;
    listed.get_mut(&second).unwrap().size_bytes += 1;
    let changed = changed_album_sources(&refreshed, &listed);
    assert_eq!(
        invalidate_album_evidence(&changed, &listed),
        HashMap::from([(first.to_str().unwrap().into(), None)])
    );
}

#[test]
fn a_row_measured_with_fewer_checks_is_reused_only_for_checks_it_covers() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let targets = [track.to_str().unwrap().to_string()];
    let mut row = evidence(&track, false);
    row.lossy_bandwidth_checked = true;
    row.analyses_run = Some(vec!["flac-md5".into(), "fingerprints".into()]);
    let listed = HashMap::from([(track.clone(), row)]);
    let md5_only = AnalysisSelection::from_names(["flac-md5"]).unwrap();

    assert_eq!(
        analysis_paths(&targets, &listed, true, md5_only, &|| false).unwrap(),
        (vec![], 1)
    );
    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track.clone()], 0)
    );
    let record = &listed[&track];
    assert!(record.coverage().unwrap().union(md5_only).covers(md5_only));
    assert!(!record.coverage().unwrap().covers(AnalysisSelection::all()));
}

#[test]
fn an_unknown_check_does_not_make_an_imported_report_complete() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let targets = [track.to_str().unwrap().to_string()];
    let mut row = evidence(&track, false);
    row.analyses_run = Some(vec!["unknown-check".into()]);
    let listed = HashMap::from([(track.clone(), row)]);

    assert_eq!(
        analysis_paths(&targets, &listed, true, AnalysisSelection::all(), &|| false).unwrap(),
        (vec![track], 0)
    );
}

#[test]
fn reanalyzing_real_audio_adds_loudness_and_keeps_the_previous_fingerprint() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.mp3");
    let reference = include_bytes!("../../../../core/tests/fixtures/lossy-bandwidth/full-320.mp3");
    std::fs::write(&track, reference).unwrap();
    let opts = ScanOptions::default();
    let fingerprints = AnalysisSelection::from_names(["fingerprints"]).unwrap();
    let loudness = AnalysisSelection::from_names(["loudness"]).unwrap();
    let previous = analyze_track(&track, &opts, fingerprints, &|| false).unwrap();
    assert!(previous.error.is_none());
    assert!(previous.integrated_lufs.is_none());
    assert!(previous.file_crc32.is_some());

    let mut row = evidence(&track, false);
    row.format.clone_from(&previous.format);
    row.codec.clone_from(&previous.codec);
    row.channels = previous.channels;
    row.declared_bits = previous.declared_bits;
    row.decoder_provenance
        .clone_from(&previous.decoder_provenance);
    row.analyses_run.clone_from(&previous.analyses_run);
    assert!(!row.can_reuse_analysis(&track, loudness));
    let selection = row.rescan_selection(&track, loudness);
    let complete = analyze_track(&track, &opts, selection, &|| false).unwrap();
    assert!(complete.error.is_none());
    assert!(complete.integrated_lufs.is_some());
    assert_eq!(complete.file_crc32, previous.file_crc32);
    assert_eq!(
        complete.analyses_run.unwrap(),
        fingerprints.union(loudness).names()
    );

    row.analyses_run = Some(selection.names());
    assert!(row.can_reuse_analysis(&track, loudness));
}

#[test]
fn rescan_refreshes_a_legacy_tail_but_keeps_measured_full_windows() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let mut row = evidence(&track, false);
    row.signal_revision = Some(8);
    row.samples_per_channel = Some(12_288);
    assert!(!row.can_reuse_analysis(&track, AnalysisSelection::all()));
    row.spectral_rolloff_85_hz = Some(1_500.0);
    assert!(row.can_reuse_analysis(&track, AnalysisSelection::all()));
    row.samples_per_channel = Some(4_096);
    assert!(!row.can_reuse_analysis(&track, AnalysisSelection::all()));
    assert!(row.can_reuse_analysis(&track, AnalysisSelection::from_names(["loudness"]).unwrap()));
}

#[test]
fn older_reports_redecode_audio_for_the_new_sample_count() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(&track, []).unwrap();
    let mut row = evidence(&track, false);
    let check = |name| AnalysisSelection::from_names([name]).unwrap();
    for version in [None, Some(1), Some(2)] {
        row.signal_revision = version;
        for channels in [1, 2] {
            row.channels = channels;
            for kind in ["spectrum", "dynamics", "authenticity", "loudness", "stereo"] {
                assert!(!row.can_reuse_analysis(&track, check(kind)));
            }
        }
        assert!(row.can_reuse_analysis(&track, check("fingerprints")));
    }
    row.signal_revision = Some(3);
    assert!(row.can_reuse_analysis(&track, check("dynamics")));
    assert!(!row.can_reuse_analysis(&track, check("spectrum")));
    assert!(!row.can_reuse_analysis(&track, check("noise-floor")));
    row.signal_revision = Some(4);
    row.channels = 2;
    assert!(row.can_reuse_analysis(&track, check("noise-floor")));
    assert!(!row.can_reuse_analysis(&track, check("stereo")));
    row.channels = 1;
    assert!(row.can_reuse_analysis(&track, check("stereo")));
    row.signal_revision = Some(5);
    assert!(row.can_reuse_analysis(&track, check("noise-floor")));
    assert!(!row.can_reuse_analysis(&track, check("spectrum")));
    row.signal_revision = Some(core::provenance::SIGNAL_REVISION);
    assert!(row.can_reuse_analysis(&track, check("spectrum")));
    assert!(row.can_reuse_analysis(&track, check("noise-floor")));
}
