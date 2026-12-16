use super::*;

fn evidence(path: &Path, has_album_evidence: bool) -> ListedEvidence {
    let metadata = path.metadata().unwrap();
    let (seconds, nanos) = core::source_modified_time(&metadata).unwrap();
    ListedEvidence {
        size_bytes: metadata.len(),
        modified_unix: Some(seconds),
        modified_subsec_nanos: Some(nanos),
        analysis_failed: false,
        format: "FLAC".into(),
        codec: None,
        channels: 2,
        declared_bits: Some(24),
        decoder_provenance: None,
        lossy_bandwidth_checked: false,
        album_eligible: true,
        has_album_evidence,
        album_evidence_paths: has_album_evidence.then(|| vec![path.to_path_buf()]),
    }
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
            &|| false,
        )
        .unwrap(),
        (vec![new.clone()], vec![old.clone()])
    );
    assert_eq!(
        analysis_paths(
            &targets,
            &HashMap::from([
                (old.clone(), evidence(&old, true)),
                (new.clone(), evidence(&new, true))
            ]),
            true,
            &|| false,
        )
        .unwrap(),
        (vec![], vec![new, old])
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

    let plan = analysis_paths(&targets, &listed, true, &|| callback(first_existing_track)).unwrap();
    assert_eq!(plan, (vec![], vec![]));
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
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![track.clone()], vec![])
    );
    listed.get_mut(&track).unwrap().lossy_bandwidth_checked = true;
    assert_eq!(
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![], vec![track])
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
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![track.clone()], vec![])
    );
    listed.get_mut(&track).unwrap().decoder_provenance =
        Some(core::provenance::DECODER_PROVENANCE.into());
    assert_eq!(
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![], vec![track])
    );
}

#[test]
fn adding_a_track_updates_the_album_proof_on_its_already_listed_first_track() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("01.flac");
    let second = dir.path().join("02.flac");
    let reference = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    std::fs::write(&first, reference).unwrap();
    std::fs::write(&second, reference).unwrap();
    let mut fresh = [core::analyze_file(&second, &ScanOptions::default())];
    let listed = HashMap::from([(first.clone(), evidence(&first, true))]);

    let cancelled =
        update_album_loudness(&mut fresh, &listed, &[], &|| true, |_, _| {}, |_, _, _| {});
    assert_eq!(cancelled[first.to_str().unwrap()], None);
    assert!(fresh[0].album_loudness.is_none());

    let mut published = false;
    let updates = update_album_loudness(
        &mut fresh,
        &listed,
        &[],
        &|| false,
        |tracks, invalidated| {
            assert_eq!(tracks[0].path, second.to_str().unwrap());
            assert!(tracks[0].album_loudness.is_none());
            assert_eq!(invalidated[first.to_str().unwrap()], None);
            published = true;
        },
        |position, total, folder| {
            assert_eq!((position, total), (1, 1));
            assert_eq!(folder, dir.path());
        },
    );
    assert!(
        published,
        "the tracks are published before the album proof is computed"
    );
    let proof = updates[first.to_str().unwrap()].as_ref().unwrap();
    let members = proof["files"].as_array().unwrap();
    assert_eq!(members.len(), 2);
    assert_eq!(proof["source_paths"][0], first.to_str().unwrap());
    assert_eq!(proof["source_paths"][1], second.to_str().unwrap());
    assert!(fresh[0].album_loudness.is_none());
}

#[test]
fn retry_finishes_missing_album_evidence_without_reanalyzing_listed_tracks() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("track.flac");
    let reference = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    std::fs::write(&file, reference).unwrap();
    let mut listed = HashMap::from([(file.clone(), evidence(&file, false))]);
    let skipped = [file.clone()];

    let mut measuring_existing = false;
    let updates = update_album_loudness(
        &mut [],
        &listed,
        &skipped,
        &|| false,
        |tracks, _| {
            assert!(
                tracks.is_empty(),
                "the existing tracks do not need reanalysis"
            );
            measuring_existing = true;
        },
        |position, total, folder| {
            assert_eq!((position, total), (1, 1));
            assert_eq!(folder, dir.path());
        },
    );
    assert!(
        measuring_existing,
        "publish the transition before measuring the album"
    );
    assert_eq!(
        updates[file.to_str().unwrap()].as_ref().unwrap()["source_paths"][0],
        file.to_str().unwrap()
    );

    let record = listed.get_mut(&file).unwrap();
    record.has_album_evidence = true;
    record.album_evidence_paths = Some(vec![file.clone()]);
    std::fs::remove_file(file).unwrap();
    assert!(update_album_loudness(
        &mut [],
        &listed,
        &skipped,
        &|| false,
        |_, _| {},
        |_, _, _| {}
    )
    .is_empty());
}

#[test]
fn rescanning_a_shortened_album_replaces_proof_for_the_previous_track_set() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("01.flac");
    let discarded = dir.path().join("02.flac");
    std::fs::write(
        &first,
        include_bytes!(
            "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
        ),
    )
    .unwrap();
    let mut previous = evidence(&first, true);
    previous.album_evidence_paths = Some(vec![first.clone(), discarded]);
    let listed = HashMap::from([(first.clone(), previous)]);
    let targets = [first.to_str().unwrap().to_string()];
    let (fresh, skipped) = analysis_paths(&targets, &listed, true, &|| false).unwrap();
    assert!(fresh.is_empty(), "the track analysis is still current");

    let updates = update_album_loudness(
        &mut [],
        &listed,
        &skipped,
        &|| false,
        |_, _| {},
        |_, _, _| {},
    );
    let proof = updates[first.to_str().unwrap()].as_ref().unwrap();
    assert_eq!(proof["source_paths"], serde_json::json!([first]));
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
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![], vec![track.clone()])
    );

    std::fs::write(&track, b"edited").unwrap();
    set_time(200_000_000);
    assert_eq!(
        analysis_paths(&targets, &listed, true, &|| false).unwrap(),
        (vec![track], vec![])
    );
}

#[test]
fn refreshed_album_member_replaces_its_old_failed_evidence() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("fixed.flac");
    std::fs::write(
        &track,
        include_bytes!(
            "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
        ),
    )
    .unwrap();
    let mut stale = evidence(&track, false);
    stale.album_eligible = false;
    stale.analysis_failed = true;
    let listed = HashMap::from([(track.clone(), stale)]);
    let mut fresh = [core::analyze_file(&track, &ScanOptions::default())];

    assert!(
        update_album_loudness(&mut fresh, &listed, &[], &|| false, |_, _| {}, |_, _, _| {})
            .is_empty()
    );
    assert_eq!(
        fresh[0].album_loudness.as_ref().unwrap()["source_paths"][0],
        track.to_str().unwrap()
    );
}

#[test]
fn retry_replaces_incomplete_album_evidence_even_when_all_tracks_were_listed() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    std::fs::write(
        &track,
        include_bytes!(
            "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
        ),
    )
    .unwrap();
    let mut previous = evidence(&track, true);
    previous.album_evidence_paths = None;
    let listed = HashMap::from([(track.clone(), previous)]);

    let updates = update_album_loudness(
        &mut [],
        &listed,
        std::slice::from_ref(&track),
        &|| false,
        |_, _| {},
        |_, _, _| {},
    );
    assert_eq!(
        updates[track.to_str().unwrap()].as_ref().unwrap()["source_paths"][0],
        track.to_str().unwrap()
    );
}

#[test]
fn album_progress_counts_only_programmes_that_will_be_measured() {
    let dir = tempfile::tempdir().unwrap();
    let reference = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    let mut listed = HashMap::new();
    let mut skipped = Vec::new();
    for (name, eligible) in [("A", true), ("B", false), ("C", true)] {
        let folder = dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        let track = folder.join("01.flac");
        std::fs::write(&track, reference).unwrap();
        let mut record = evidence(&track, false);
        record.album_eligible = eligible;
        listed.insert(track.clone(), record);
        skipped.push(track);
    }

    let mut progress = Vec::new();
    let updates = update_album_loudness(
        &mut [],
        &listed,
        &skipped,
        &|| false,
        |_, _| {},
        |position, total, folder| progress.push((position, total, file_name(folder))),
    );
    assert_eq!(progress, [(1, 2, "A".into()), (2, 2, "C".into())]);
    assert_eq!(updates.len(), 2);
}

#[test]
fn analysis_updates_use_the_frontend_channel_payload() {
    let report = core::folder_report(Path::new("album"), Vec::new());
    let preview = AnalysisUpdate::TracksReady(AnalysisPreview {
        report,
        album_updates: HashMap::new(),
    });
    let value = serde_json::to_value(preview).unwrap();
    assert_eq!(value["kind"], "tracks_ready");
    assert_eq!(value["report"]["files"], serde_json::json!([]));
    assert_eq!(value["album_updates"], serde_json::json!({}));

    let progress = AnalysisUpdate::AlbumProgress {
        position: 1,
        total: 2,
        album: "A".into(),
    };
    assert_eq!(
        serde_json::to_value(progress).unwrap(),
        serde_json::json!({"kind": "album_progress", "position": 1, "total": 2, "album": "A"})
    );
}

#[test]
fn matching_album_paths_cannot_validate_evidence_with_an_ineligible_member() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("01.flac");
    let second = dir.path().join("02.flac");
    std::fs::write(&first, []).unwrap();
    std::fs::write(&second, []).unwrap();
    let mut previous = evidence(&first, true);
    previous.album_evidence_paths = Some(vec![first.clone(), second.clone()]);
    let mut ineligible = evidence(&second, false);
    ineligible.album_eligible = false;
    let listed = HashMap::from([(first.clone(), previous), (second.clone(), ineligible)]);

    let invalidated = update_album_loudness(
        &mut [],
        &listed,
        &[first.clone(), second],
        &|| false,
        |_, _| panic!("an unchanged track listing must not be published"),
        |_, _, _| panic!("the ineligible album must not start a measurement"),
    );
    assert_eq!(invalidated.get(first.to_str().unwrap()), Some(&None));
}
