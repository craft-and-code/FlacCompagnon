use super::*;

#[test]
fn forces_the_extension_it_promises() {
    let out = stem_with_ext("/tmp/report.csv", "json").expect("valid");
    assert_eq!(out, PathBuf::from("/tmp/report.json"));
    // Already correct: unchanged.
    let out = stem_with_ext("/tmp/report.json", "json").expect("valid");
    assert_eq!(out, PathBuf::from("/tmp/report.json"));
    // No extension at all: one is added.
    let out = stem_with_ext("/tmp/report", "csv").expect("valid");
    assert_eq!(out, PathBuf::from("/tmp/report.csv"));
}

/// A frontend asking to write "evil.sh" must still get a .csv — this is
/// the whole point of forcing the extension backend-side.
#[test]
fn a_hostile_extension_cannot_survive() {
    let out = stem_with_ext("/tmp/evil.sh", "csv").expect("valid");
    assert_eq!(out, PathBuf::from("/tmp/evil.csv"));
    let out = stem_with_ext("/tmp/evil.command", "json").expect("valid");
    assert_eq!(out, PathBuf::from("/tmp/evil.json"));
}

#[test]
fn updating_an_open_report_preserves_the_original_json_extension() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Album.JSON");
    let mut report = FolderReport {
        root: "/old".into(),
        files: Vec::new(),
        has_flac: false,
    };
    core::report::write_json(&path, &report).unwrap();
    report.root = "/new".into();

    let written = tauri::async_runtime::block_on(save_report_json(
        path.to_string_lossy().into_owned(),
        report,
    ))
    .unwrap();

    assert_eq!(Path::new(&written), path);
    assert_eq!(core::report::read_json(&path).unwrap().root, "/new");
}

#[test]
fn rejects_a_destination_with_no_file_name() {
    assert!(stem_with_ext("", "csv").is_err());
    assert!(stem_with_ext("/", "csv").is_err());
    assert!(stem_with_ext("..", "csv").is_err());
}

#[test]
fn report_write_error_names_the_report_and_destination() {
    let path = Path::new("/Users/example/Desktop/Album.json");
    let error = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
    let message = report_write_error(path, "JSON", &error);

    assert!(message.contains("JSON report"));
    assert!(message.contains(&path.display().to_string()));
    #[cfg(target_os = "macos")]
    assert!(message.contains("Files & Folders"));
}

#[test]
fn an_audio_destination_name_cannot_overwrite_the_original_track() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.wav");
    std::fs::write(&audio, b"original audio").unwrap();
    let report = FolderReport {
        root: "/music".to_string(),
        files: vec![],
        has_flac: false,
    };
    tauri::async_runtime::block_on(save_report_json(
        audio.to_string_lossy().into_owned(),
        report,
    ))
    .unwrap();
    assert!(dir.path().join("track.json").exists());
    assert_eq!(std::fs::read(audio).unwrap(), b"original audio");
}

#[test]
fn a_playlist_with_a_multiline_path_preserves_the_existing_export() {
    use flaccompagnon_services::playlist::{PlaylistEntry, PlaylistFormat};

    let dir = tempfile::tempdir().unwrap();
    for (ext, format) in [
        ("m3u", PlaylistFormat::Simple),
        ("m3u8", PlaylistFormat::Extended),
    ] {
        let path = dir.path().join("album").with_extension(ext);
        std::fs::write(&path, "original playlist\n").unwrap();
        let result = tauri::async_runtime::block_on(save_playlist(
            path.to_string_lossy().into_owned(),
            vec![PlaylistEntry {
                path: "/music/first line\nsecond line.flac".into(),
                duration_secs: 42.0,
                title: None,
                artist: None,
            }],
            format,
        ));
        assert!(result.unwrap_err().contains("line break"));
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            "original playlist\n"
        );
    }
}
