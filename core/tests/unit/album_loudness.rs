use super::*;

fn album_csv_cells(csv: &str) -> impl Iterator<Item = &str> {
    let mut lines = csv.lines();
    let album_at = lines
        .next()
        .unwrap()
        .split(',')
        .position(|col| col == "album_integrated_lufs")
        .unwrap();
    lines.map(move |row| row.split(',').nth(album_at).unwrap())
}

fn wave(path: &Path, amplitude: f32) {
    let mut writer = hound::WavWriter::create(
        path,
        hound::WavSpec {
            channels: 1,
            sample_rate: 48000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )
    .unwrap();
    for frame in 0..24000 {
        writer
            .write_sample(amplitude * (std::f32::consts::TAU * 1000. * frame as f32 / 48000.).sin())
            .unwrap();
    }
    writer.finalize().unwrap();
}
#[test]
fn album_evidence_roundtrips_once_and_expires_when_any_member_changes() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("01.wav");
    let b = dir.path().join("02.wav");
    wave(&a, 0.1);
    wave(&b, 0.2);
    let mut files = vec![
        crate::analyze_file(&a, &Default::default()),
        crate::analyze_file(&b, &Default::default()),
    ];
    analyze(&mut files, &|| false).unwrap();
    assert!(
        files[0].album_loudness.as_ref().unwrap()["measurement"]["integrated_lufs"].is_number()
    );
    assert!(files[1].album_loudness.is_none());
    let report = crate::folder_report(dir.path(), files);
    let csv = crate::report::build_csv(&report);
    let values: Vec<_> = album_csv_cells(&csv).collect();
    assert_eq!(values.len(), 2);
    assert!(values.iter().all(|value| value.parse::<f64>().is_ok()));
    let mut unmeasured = report.clone();
    unmeasured.files[0].album_loudness = None;
    let unmeasured_csv = crate::report::build_csv(&unmeasured);
    assert_eq!(unmeasured_csv.lines().next(), csv.lines().next());
    assert!(album_csv_cells(&unmeasured_csv).all(str::is_empty));
    let restored = crate::report::parse_json(&crate::report::build_json(&report).unwrap()).unwrap();
    assert_eq!(
        restored.files[0].album_loudness,
        report.files[0].album_loudness
    );
    let mut foreign =
        crate::report::parse_json(&crate::report::build_json(&report).unwrap()).unwrap();
    let aliases = [r"C:\album\01.wav", r"C:\album\02.wav"];
    for (row, path) in foreign.files.iter_mut().zip(aliases) {
        row.path = path.into();
    }
    foreign.files[0].album_loudness.as_mut().unwrap()["source_paths"] = serde_json::json!(aliases);
    assert!(
        album_csv_cells(&crate::report::build_csv(&foreign)).eq(values),
        "foreign absolute path spellings remain displayable without native path resolution"
    );
    let before = restored.files[0].album_loudness.clone();
    let mut files = restored.files;
    wave(&b, 0.5);
    analyze(&mut files, &|| false).unwrap();
    assert_ne!(files[0].album_loudness, before);
    assert!(analyze(&mut files, &|| true).is_err());
    files[1].error = Some("failed member".into());
    analyze(&mut files, &|| false).unwrap();
    assert!(files.iter().all(|file| file.album_loudness.is_none()));
    std::fs::remove_file(&a).unwrap();
    std::fs::remove_file(&b).unwrap();
    assert_eq!(
        crate::report::build_csv(&report),
        csv,
        "historical export is independent of source availability"
    );
}
#[test]
fn omitted_loudness_and_failed_members_do_not_create_partial_album_evidence() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("01.wav");
    wave(&a, 0.1);
    let mut files = vec![crate::analyze_file_selected(
        &a,
        &Default::default(),
        AnalysisSelection::from_names(["bit-depth"]).unwrap(),
    )];
    analyze(&mut files, &|| false).unwrap();
    assert!(files[0].album_loudness.is_none());
}

#[test]
fn csv_uses_album_source_aliases_and_prefers_current_complete_evidence() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.wav");
    wave(&track, 0.1);
    let mut current = crate::analyze_file(&track, &Default::default());
    let current_path = current.path.clone();
    let actual_stamped_path = dir.path().join("canonical.wav");
    current.album_loudness = Some(serde_json::json!({
        "measurement": {"integrated_lufs": -18.5},
        "files": [{"path": actual_stamped_path}],
        "source_paths": [current_path],
    }));

    let mut canonical = current.clone();
    canonical.path = actual_stamped_path.to_str().unwrap().into();
    canonical.album_loudness = None;
    let mut historical = current.clone();
    historical.path = dir.path().join("historical.wav").to_str().unwrap().into();
    historical.album_loudness = Some(serde_json::json!({
        "measurement": {"integrated_lufs": -22.0},
        "files": [{"path": canonical.path}, {"path": historical.path}],
        "source_paths": [current_path, historical.path],
        "historical": true,
    }));
    let mut failed = current.clone();
    failed.path = dir.path().join("failed.wav").to_str().unwrap().into();
    failed.album_loudness = Some(serde_json::json!({
        "measurement": {"integrated_lufs": -55.0},
        "files": [{"path": failed.path}],
        "complete": false,
    }));

    let report = crate::folder_report(dir.path(), vec![current, canonical, historical, failed]);
    let csv = crate::report::build_csv(&report);
    let album_values: Vec<_> = album_csv_cells(&csv).collect();
    assert_eq!(album_values, ["-18.5", "", "-22.0", ""]);
}

#[test]
fn a_new_track_at_a_relocated_path_does_not_inherit_the_historical_album_level() {
    let dir = tempfile::tempdir().unwrap();
    let original = dir.path().join("original.wav");
    let moved = dir.path().join("moved.wav");
    wave(&original, 0.1);
    let mut previous = crate::analyze_file(&original, &Default::default());
    let original_path = previous.path.clone();
    previous.path = moved.to_str().unwrap().into();
    previous.album_loudness = Some(serde_json::json!({
        "measurement": {"integrated_lufs": -18.5},
        "files": [{"path": original_path}],
        "source_paths": [previous.path],
        "historical": true,
    }));
    wave(&original, 0.4);
    let replacement = crate::analyze_file(&original, &Default::default());

    let report = crate::folder_report(dir.path(), vec![previous, replacement]);
    let csv = crate::report::build_csv(&report);
    assert_eq!(album_csv_cells(&csv).collect::<Vec<_>>(), ["-18.5", ""]);
}
