use super::*;

#[test]
fn only_the_absent_paths_come_back() {
    let dir = tempfile::tempdir().expect("tempdir");
    let here = dir.path().join("here.flac");
    std::fs::write(&here, b"x").expect("write");
    let gone = dir.path().join("gone.flac");
    // A directory sitting where a track used to be is still "missing":
    // the row cannot be played, tagged or converted from it.
    let as_dir = dir.path().join("now-a-folder.flac");
    std::fs::create_dir(&as_dir).expect("mkdir");

    let out = find_missing_paths(vec![
        here.to_string_lossy().into(),
        gone.to_string_lossy().into(),
        as_dir.to_string_lossy().into(),
    ]);
    assert_eq!(out.len(), 2, "{out:?}");
    assert!(out.iter().any(|p| p.ends_with("gone.flac")));
    assert!(out.iter().any(|p| p.ends_with("now-a-folder.flac")));
}

#[test]
fn an_empty_request_is_an_empty_answer() {
    assert!(find_missing_paths(Vec::new()).is_empty());
}
#[test]
fn relative_file_manager_arguments_cannot_be_interpreted_as_options() {
    let current = std::env::current_dir().unwrap();
    let dir = tempfile::tempdir_in(&current).unwrap();
    let file = dir.path().join("-R");
    std::fs::write(&file, b"audio").unwrap();
    let relative = file.strip_prefix(&current).unwrap();
    let resolved = browser_path(relative.to_str().unwrap(), "File").unwrap();
    assert!(resolved.is_absolute());
    assert_eq!(resolved, file.canonicalize().unwrap());
}

#[test]
fn a_restored_source_is_never_repointed_to_a_different_copy() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("old");
    let new = dir.path().join("new");
    std::fs::create_dir(&old).unwrap();
    std::fs::create_dir(&new).unwrap();
    let restored = old.join("restored.flac");
    let still_missing = old.join("missing.flac");
    std::fs::write(&restored, b"restored original").unwrap();
    std::fs::write(new.join("restored.flac"), b"another recording").unwrap();
    std::fs::write(new.join("missing.flac"), b"moved audio").unwrap();

    let found = tauri::async_runtime::block_on(relocate_paths(
        vec![
            restored.to_str().unwrap().into(),
            still_missing.to_str().unwrap().into(),
        ],
        new.to_str().unwrap().into(),
    ))
    .unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].from, still_missing.to_str().unwrap());
    assert_eq!(found[0].to, new.join("missing.flac").to_str().unwrap());
}

#[test]
fn reveal_skips_missing_and_duplicate_files_and_caps_the_folders() {
    let dir = tempfile::tempdir().expect("tempdir");
    let mut paths = Vec::new();
    for folder in 0..7 {
        let sub = dir.path().join(format!("album{folder}"));
        std::fs::create_dir(&sub).expect("mkdir");
        for track in 0..2 {
            let file = sub.join(format!("{track}.flac"));
            std::fs::write(&file, b"x").expect("write");
            paths.push(file.to_string_lossy().into_owned());
        }
    }
    paths.insert(1, dir.path().join("gone.flac").to_string_lossy().into());
    paths.push(paths[0].clone());

    let targets = reveal_targets(&paths);
    // Two files from each of the first five folders, in request order.
    assert_eq!(targets.len(), 2 * MAX_REVEAL_FOLDERS, "{targets:?}");
    assert!(targets[0].ends_with("album0/0.flac"));
    assert!(targets[1].ends_with("album0/1.flac"));
    assert!(targets
        .iter()
        .all(|p| !p.to_string_lossy().contains("album5")));
}

#[test]
fn revealing_only_missing_files_is_an_error() {
    let dir = tempfile::tempdir().expect("tempdir");
    let gone = dir.path().join("gone.flac").to_string_lossy().into_owned();
    assert_eq!(reveal_files(vec![gone]), Err("File not found.".to_string()));
}

#[test]
fn opening_audio_expands_folders_without_decoding_or_duplicating_files() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path().join("Album");
    std::fs::create_dir(&album).unwrap();
    let track = album.join("track.flac");
    // A recognized header with no frames would fail a FLAC decode.
    std::fs::write(&track, b"fLaC").unwrap();
    std::fs::write(album.join("notes.txt"), b"notes").unwrap();

    let report = list_audio_paths(&[
        dir.path().to_string_lossy().into(),
        track.to_string_lossy().into(),
    ])
    .unwrap();
    let [file] = report.files.as_slice() else {
        panic!("expected one audio row");
    };
    assert_eq!(file.path, track.to_string_lossy());
    assert_eq!(file.format, "FLAC");
    assert_eq!(file.size_bytes, 4);
    assert_eq!(file.analyses_run, Some(Vec::new()));
    assert!(file.error.is_none());
    assert!(file.flac_md5.is_none());
    assert!(file.file_md5.is_none());
    assert!(list_audio_paths(&[album.join("notes.txt").to_string_lossy().into()]).is_err());
}
