use super::*;

fn evidence(has_album_evidence: bool) -> ListedEvidence {
    ListedEvidence {
        album_eligible: true,
        has_album_evidence,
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
            &HashMap::from([(old.clone(), evidence(true))]),
            true
        )
        .unwrap(),
        (vec![new.clone()], vec![old.clone()])
    );
    assert_eq!(
        analysis_paths(
            &targets,
            &HashMap::from([(old.clone(), evidence(true)), (new.clone(), evidence(true))]),
            true
        )
        .unwrap(),
        (vec![], vec![new, old])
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
    let listed = HashMap::from([(first.clone(), evidence(true))]);

    let cancelled = update_album_loudness(&mut fresh, &listed, &[], &|| true);
    assert_eq!(cancelled[first.to_str().unwrap()], None);
    assert!(fresh[0].album_loudness.is_none());

    let updates = update_album_loudness(&mut fresh, &listed, &[], &|| false);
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
    let mut listed = HashMap::from([(file.clone(), evidence(false))]);
    let skipped = [file.clone()];

    let updates = update_album_loudness(&mut [], &listed, &skipped, &|| false);
    assert_eq!(
        updates[file.to_str().unwrap()].as_ref().unwrap()["source_paths"][0],
        file.to_str().unwrap()
    );

    listed.get_mut(&file).unwrap().has_album_evidence = true;
    std::fs::remove_file(file).unwrap();
    assert!(update_album_loudness(&mut [], &listed, &skipped, &|| false).is_empty());
}
