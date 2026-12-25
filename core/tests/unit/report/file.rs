use super::*;

fn empty_report() -> FolderReport {
    FolderReport {
        root: "/music".into(),
        files: vec![],
        has_flac: false,
    }
}

#[test]
fn a_destination_created_during_export_is_never_replaced_in_create_mode() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("track.png");
    let late_writer = || {
        if std::fs::read_dir(dir.path()).unwrap().next().is_some() {
            std::fs::write(&dest, b"other image").unwrap();
        }
        false
    };
    let error = write_new_atomic_bytes(&dest, b"new image", &late_writer).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
    assert_eq!(std::fs::read(&dest).unwrap(), b"other image");
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn oversized_reports_are_rejected_before_reading_their_contents() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("large.json");
    File::create(&path)
        .unwrap()
        .set_len(MAX_JSON_BYTES + 1)
        .unwrap();
    assert!(read_json(&path).unwrap_err().contains("64 MiB"));
}

#[test]
fn report_export_uses_compact_json_when_pretty_json_exceeds_the_import_limit() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("report.json");
    let report = empty_report();
    let size = serde_json::to_string(&json_snapshot(&report))
        .unwrap()
        .len() as u64;
    assert!(crate::report::build_json(&report).unwrap().len() as u64 > size);

    write_json_with_limit(&dest, &report, size).unwrap();
    assert_eq!(dest.metadata().unwrap().len(), size);
    assert_eq!(read_json(&dest).unwrap().root, report.root);
}

#[test]
fn report_that_exceeds_the_limit_even_in_compact_form_preserves_the_previous_export() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("report.json");
    let report = empty_report();
    let previous = crate::report::build_json(&report).unwrap();
    std::fs::write(&dest, &previous).unwrap();
    let size = serde_json::to_string(&json_snapshot(&report))
        .unwrap()
        .len() as u64;

    let error = write_json_with_limit(&dest, &report, size - 1).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::InvalidData);
    assert_eq!(std::fs::read_to_string(dest).unwrap(), previous);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn malformed_report_is_rejected_without_panicking() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("broken.json");
    std::fs::write(&path, b"{broken").unwrap();
    assert!(read_json(&path).is_err());
}

#[test]
fn replacing_a_hardlinked_report_does_not_truncate_its_other_name() {
    let dir = tempfile::tempdir().unwrap();
    let original = dir.path().join("original.json");
    let destination = dir.path().join("export.json");
    std::fs::write(&original, b"original bytes").unwrap();
    std::fs::hard_link(&original, &destination).unwrap();
    write_json(&destination, &empty_report()).unwrap();
    assert_eq!(std::fs::read(&original).unwrap(), b"original bytes");
    assert_eq!(read_json(&destination).unwrap().root, "/music");
}

#[test]
fn cancelling_after_staging_preserves_the_previous_image_and_removes_the_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let destination = dir.path().join("track.png");
    std::fs::write(&destination, b"previous PNG").unwrap();

    let cancelled = || std::fs::read_dir(dir.path()).unwrap().count() > 1;
    let error = write_atomic_bytes_cancellable(&destination, b"new PNG", &cancelled).unwrap_err();

    assert_eq!(error.kind(), io::ErrorKind::Interrupted);
    assert_eq!(std::fs::read(destination).unwrap(), b"previous PNG");
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn json_and_csv_replace_reports_with_complete_output() {
    let dir = tempfile::tempdir().unwrap();
    let report = empty_report();
    let json = dir.path().join("report.json");
    let csv = dir.path().join("report.csv");
    for _ in 0..2 {
        write_json(&json, &report).unwrap();
        write_csv(&csv, &report).unwrap();
    }
    assert_eq!(read_json(&json).unwrap().root, report.root);
    assert_eq!(std::fs::read_to_string(csv).unwrap(), build_csv(&report));
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
}

#[cfg(unix)]
#[test]
fn report_exports_never_follow_a_symlink_into_audio() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.flac");
    let destination = dir.path().join("export.json");
    std::fs::write(&audio, b"audio bytes").unwrap();
    std::os::unix::fs::symlink(&audio, &destination).unwrap();
    assert!(write_json(&destination, &empty_report()).is_err());
    assert!(write_csv(&destination, &empty_report()).is_err());
    assert_eq!(std::fs::read(&audio).unwrap(), b"audio bytes");
}

#[cfg(unix)]
#[test]
fn named_pipe_reports_are_rejected_without_opening_them() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("pipe.json");
    assert!(std::process::Command::new("mkfifo")
        .arg(&path)
        .status()
        .unwrap()
        .success());
    assert!(read_json(&path).is_err());
    assert!(open_regular_file(&path).is_err());
    assert!(write_json(&path, &empty_report()).is_err());
}
