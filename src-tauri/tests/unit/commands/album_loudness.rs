use super::*;
use flaccompagnon_core as core;
use serde_json::json;
use std::cell::Cell;

fn write_track(root: &Path, relative_path: &str) -> PathBuf {
    let path = root.join(relative_path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let reference = include_bytes!("../../../../core/tests/fixtures/lossy-bandwidth/full-320.mp3");
    std::fs::write(&path, reference).unwrap();
    path
}

fn listed_track(path: &Path, proof: Option<Value>) -> AlbumTrack {
    serde_json::from_value(listed_track_data(path, proof)).unwrap()
}

fn listed_track_data(path: &Path, proof: Option<Value>) -> Value {
    let metadata = path.metadata().unwrap();
    let (seconds, nanos) = core::source_modified_time(&metadata).unwrap();
    json!({
        "path": path,
        "size_bytes": metadata.len(),
        "modified_unix": seconds,
        "modified_subsec_nanos": nanos,
        "analysis_failed": false,
        "format": "MP3",
        "codec": "MP3",
        "channels": 2,
        "declared_bits": null,
        "decoder_provenance": core::provenance::DECODER_PROVENANCE,
        "lossy_bandwidth_checked": true,
        "has_album_evidence": proof.is_some(),
        "album_loudness": proof,
    })
}

#[test]
fn selecting_one_disc_measures_every_listed_disc_in_the_album() {
    let dir = tempfile::tempdir().unwrap();
    let first = write_track(dir.path(), "A/CD1/01.mp3");
    let second = write_track(dir.path(), "A/CD2/01.mp3");
    let other = write_track(dir.path(), "B/01.mp3");
    let previous_failure = json!({"version": 1, "complete": false, "error": "Source unavailable"});
    let listed = vec![
        listed_track(&second, Some(previous_failure)),
        listed_track(&other, None),
        listed_track(&first, None),
    ];
    let mut progress = Vec::new();
    let result = measure_listed_albums(listed, std::slice::from_ref(&second), &|| false, |step| {
        progress.push(serde_json::to_value(step).unwrap());
    });

    assert_eq!(progress, [json!({"position": 1, "total": 1, "album": "A"})]);
    assert_eq!(result.measured, 1);
    assert!(!result.cancelled);
    assert!(result.errors.is_empty());
    assert_eq!(result.album_updates[second.to_str().unwrap()], None);
    assert!(!result.album_updates.contains_key(other.to_str().unwrap()));
    let proof = result.album_updates[first.to_str().unwrap()]
        .as_ref()
        .unwrap();
    assert_eq!(proof["source_paths"], json!([first, second]));
    assert!(proof["measurement"]["integrated_lufs"].is_number());

    let mut row = core::analyze_file(&first, &Default::default());
    row.album_loudness = Some(proof.clone());
    let report = core::folder_report(dir.path(), vec![row]);
    let restored = core::report::parse_json(&core::report::build_json(&report).unwrap()).unwrap();
    assert_eq!(restored.files[0].album_loudness.as_ref(), Some(proof));
}

#[test]
fn cancelling_the_second_album_keeps_the_first_measurement() {
    let dir = tempfile::tempdir().unwrap();
    let first = write_track(dir.path(), "A/01.mp3");
    let second = write_track(dir.path(), "B/01.mp3");
    let listed = vec![listed_track(&second, None), listed_track(&first, None)];
    let cancel = Cell::new(false);
    let mut progress = Vec::new();
    let result = measure_listed_albums(listed, &[], &|| cancel.get(), |step| {
        progress.push((step.position, step.total, step.album));
        if step.position == 2 {
            cancel.set(true);
        }
    });
    assert_eq!(progress, [(1, 2, "A".into()), (2, 2, "B".into())]);
    assert!(result.cancelled);
    assert_eq!(result.measured, 1);
    assert!(result.errors.is_empty());
    assert!(result.album_updates[first.to_str().unwrap()].is_some());
    assert!(!result.album_updates.contains_key(second.to_str().unwrap()));
}

#[test]
fn album_refusals_explain_the_failed_check_instead_of_suggesting_reimport() {
    let dir = tempfile::tempdir().unwrap();
    let path = write_track(dir.path(), "A/01.flac");
    for (field, value, reason) in [
        (
            "flac_md5",
            json!({"state": "Mismatch"}),
            "FLAC MD5 mismatch",
        ),
        ("analysis_failed", json!(true), "analysis failed"),
        ("analyses_run", json!(["clipping"]), "Enable Loudness"),
    ] {
        let mut data = listed_track_data(&path, None);
        data["format"] = json!("FLAC");
        data["codec"] = json!("FLAC");
        data[field] = value;
        let track = serde_json::from_value(data).unwrap();
        let batch = measure_listed_albums(vec![track], &[], &|| false, |_| {});
        assert_eq!(batch.measured, 0);
        assert!(batch.album_updates.is_empty());
        assert_eq!(batch.errors.len(), 1);
        let error = &batch.errors[0];
        assert!(
            error.contains("01.flac") && error.contains(reason),
            "{error}"
        );
        assert!(!error.contains("Add 01.flac again"), "{error}");
    }
}

#[test]
fn unavailable_members_do_not_publish_partial_evidence_or_prevent_other_albums() {
    let dir = tempfile::tempdir().unwrap();
    let first = write_track(dir.path(), "A/01.mp3");
    let missing = write_track(dir.path(), "A/02.mp3");
    let ineligible = write_track(dir.path(), "B/01.mp3");
    let good = write_track(dir.path(), "C/01.mp3");
    let mut excluded = listed_track_data(&ineligible, None);
    excluded["analyses_run"] = json!(["bit-depth"]);
    let listed = vec![
        listed_track(&first, None),
        listed_track(&missing, None),
        serde_json::from_value(excluded).unwrap(),
        listed_track(&good, None),
    ];
    std::fs::remove_file(missing).unwrap();

    let result = measure_listed_albums(listed, &[], &|| false, |_| {});
    assert_eq!(result.measured, 1);
    assert_eq!(result.errors.len(), 2);
    assert!(result.errors[0].contains("Add 02.mp3 again"));
    assert!(result.errors[1].contains("01.mp3 — Enable Loudness"));
    assert_eq!(result.album_updates.len(), 1);
    assert!(result.album_updates[good.to_str().unwrap()].is_some());
}

#[test]
fn a_current_lossy_track_can_contribute_to_album_loudness_without_a_bandwidth_check() {
    let dir = tempfile::tempdir().unwrap();
    let path = write_track(dir.path(), "Album/01.mp3");
    let mut payload = listed_track_data(&path, None);
    payload["lossy_bandwidth_checked"] = json!(false);
    let track = serde_json::from_value(payload).unwrap();

    let result = measure_listed_albums(vec![track], &[], &|| false, |_| {});

    assert_eq!(result.measured, 1, "{:?}", result.errors);
    let proof = result.album_updates[path.to_str().unwrap()]
        .as_ref()
        .unwrap();
    assert!(proof["measurement"]["integrated_lufs"].is_number());
}

#[test]
fn current_saved_proofs_are_reused_only_for_the_exact_programme() {
    let dir = tempfile::tempdir().unwrap();
    let first = write_track(dir.path(), "A/01.mp3");
    let second = write_track(dir.path(), "A/02.mp3");
    let mut prior = album_loudness::measure(std::slice::from_ref(&first), [], &|| false).unwrap();
    prior["measurement"]["integrated_lufs"] = json!(-42.25);

    let result = measure_listed_albums(
        vec![listed_track(&first, Some(prior.clone()))],
        &[],
        &|| false,
        |_| {},
    );
    assert_eq!(
        result.album_updates[first.to_str().unwrap()].as_ref(),
        Some(&prior)
    );

    let grown = measure_listed_albums(
        vec![
            listed_track(&first, Some(prior)),
            listed_track(&second, None),
        ],
        &[],
        &|| false,
        |_| {},
    );
    let proof = grown.album_updates[first.to_str().unwrap()]
        .as_ref()
        .unwrap();
    assert_eq!(proof["source_paths"], json!([first, second]));
    assert_ne!(proof["measurement"]["integrated_lufs"], json!(-42.25));
}
