use std::path::Path;
use std::process::Command;

use flaccompagnon_core::report;

#[test]
fn cli_json_round_trips_as_a_desktop_report() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let audio = dir.path().join("tone.wav");
    let output = dir.path().join("report.json");
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&audio, spec).expect("fixture WAV");
    for _ in 0..4_410 {
        writer.write_sample(0i16).expect("sample");
    }
    writer.finalize().expect("complete WAV");

    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .arg("--show-results")
        .arg("--json")
        .arg(&output)
        .arg(&audio)
        .output()
        .expect("run CLI");
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert!(
        String::from_utf8_lossy(&result.stdout).contains("Loudness:"),
        "--show-results enables terminal results alongside JSON export"
    );
    assert!(
        String::from_utf8_lossy(&result.stderr).contains("[1/1]"),
        "the terminal shows analysis progress"
    );
    let progress = String::from_utf8_lossy(&result.stderr);
    let text = String::from_utf8_lossy(&result.stdout);
    assert!(text.contains("Spectral cutoff: —"), "{text}");
    assert!(text.contains("Suspected clicks: 0"), "{text}");
    for internal in ["Some(", "None", "DcOffset {", "Clean — Clean"] {
        assert!(!text.contains(internal), "{text}");
    }
    assert!(!progress.contains('\r'), "redirected logs must not animate");
    assert!(
        !progress.contains('\u{1b}'),
        "redirected logs must not contain terminal escapes"
    );
    assert_eq!(
        progress.matches("Analyzing ").count(),
        1,
        "each file is logged once"
    );
    let text = std::fs::read_to_string(output).expect("report was written");
    let parsed = report::parse_json(&text).expect("same re-importable JSON as desktop");
    assert_eq!(parsed.files.len(), 1);
    assert_eq!(parsed.files[0].path, audio.to_string_lossy());
}

fn silent_audio(path: &std::path::Path) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).unwrap();
    for _ in 0..4410 {
        writer.write_sample(0i16).unwrap();
    }
    writer.finalize().unwrap();
}

fn run(options: &[&str], target: &std::path::Path) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .args(options)
        .arg(target)
        .output()
        .unwrap()
}

#[test]
fn json_exit_is_nonzero_when_explicit_inputs_are_missing() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("tone.wav");
    silent_audio(&audio);

    for pass in 0..2 {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(dir.path())
            .args([
                "--json",
                "report.json",
                "missing-folder/typo.wav",
                "tone.wav",
                "other.wav",
            ])
            .output()
            .unwrap();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert_eq!(result.status.code(), Some(1), "{stderr}");
        for path in ["missing-folder/typo.wav", "other.wav"] {
            assert!(stderr.contains(path), "{stderr}");
        }
        if pass > 0 {
            assert!(stderr.contains("Reusing"), "{stderr}");
        }
        let parsed = report::read_json(&dir.path().join("report.json")).unwrap();
        assert_eq!(
            Path::new(&parsed.root).canonicalize().unwrap(),
            dir.path().canonicalize().unwrap()
        );
        assert_eq!(parsed.files.len(), 1);
        assert_eq!(
            Path::new(&parsed.files[0].path).canonicalize().unwrap(),
            audio.canonicalize().unwrap()
        );
    }
}

#[test]
fn explicitly_named_non_audio_input_fails_without_losing_valid_results() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    silent_audio(&root.join("track.wav"));
    std::fs::write(root.join("cover.txt"), b"album cover notes").unwrap();
    let args = ["--json", "report.json", "track.wav"];
    let run = |extra| {
        Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(root)
            .args(args)
            .arg(extra)
            .output()
            .unwrap()
    };
    let result = run("cover.txt");
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert_eq!(result.status.code(), Some(1), "{stderr}");
    assert!(stderr.contains("cover.txt"), "{stderr}");
    assert!(
        stderr.contains("expected a supported audio file or folder"),
        "{stderr}"
    );
    let saved = report::read_json(&root.join("report.json")).unwrap();
    assert_eq!(saved.files.len(), 1);
    assert_eq!(saved.files[0].file_name, "track.wav");
    assert!(
        run(".").status.success(),
        "directory scans skip non-audio entries"
    );
}

#[test]
fn json_reports_missing_input_even_when_no_audio_can_be_analyzed() {
    let dir = tempfile::tempdir().unwrap();
    let destination = dir.path().join("report.json");
    let missing = dir.path().join("typo.wav");
    let result = run(&["--json", destination.to_str().unwrap()], &missing);

    assert_eq!(result.status.code(), Some(1));
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert!(stderr.contains("typo.wav"), "{stderr}");
    assert!(!destination.exists());
}

#[cfg(unix)]
#[test]
fn an_unreadable_explicit_folder_fails_even_if_the_report_has_other_files() {
    use std::fs::{self, Permissions};
    use std::os::unix::fs::PermissionsExt;

    let dir = tempfile::tempdir().unwrap();
    let unreadable = dir.path().join("unreadable-album");
    fs::create_dir(&unreadable).unwrap();
    silent_audio(&unreadable.join("hidden.wav"));
    silent_audio(&dir.path().join("tone.wav"));
    fs::set_permissions(&unreadable, Permissions::from_mode(0o000)).unwrap();

    // A privileged test runner can list mode-000 directories.
    if fs::read_dir(&unreadable).is_ok() {
        fs::set_permissions(&unreadable, Permissions::from_mode(0o700)).unwrap();
        return;
    }
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .current_dir(dir.path())
        .args(["--json", "report.json", "tone.wav", "unreadable-album"])
        .output();
    fs::set_permissions(&unreadable, Permissions::from_mode(0o700)).unwrap();

    let result = result.unwrap();
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert_eq!(result.status.code(), Some(1), "{stderr}");
    assert!(
        stderr.contains("unreadable-album: could not access input path"),
        "{stderr}"
    );
    let parsed = report::read_json(&dir.path().join("report.json")).unwrap();
    assert_eq!(parsed.files.len(), 1);
    assert_eq!(parsed.files[0].file_name, "tone.wav");
}

#[test]
fn directory_scans_keep_skipping_unusable_entries() {
    let dir = tempfile::tempdir().unwrap();
    silent_audio(&dir.path().join("tone.wav"));
    std::fs::write(dir.path().join("notes.txt"), "not audio").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("missing.wav", dir.path().join("broken.wav")).unwrap();
    let destination = dir.path().join("report.json");
    let result = run(&["--json", destination.to_str().unwrap()], dir.path());

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let parsed = report::read_json(&destination).unwrap();
    assert_eq!(parsed.files.len(), 1);
    assert_eq!(parsed.files[0].file_name, "tone.wav");
}

#[test]
fn missing_explicit_input_fails_without_json_including_integrity_only() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("tone.wav");
    silent_audio(&audio);
    for options in [vec!["--show-results"], vec!["-a", "flac-md5"]] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(dir.path())
            .args(options)
            .args(["tone.wav", "missing-album"])
            .output()
            .unwrap();
        let stderr = String::from_utf8_lossy(&result.stderr);
        assert_eq!(result.status.code(), Some(1), "{stderr}");
        assert!(stderr.contains("missing-album"), "{stderr}");
        assert!(stderr.contains("Analyzing"), "{stderr}");
    }
}

#[test]
fn lowercase_v_shows_version() {
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .arg("-v")
        .output()
        .unwrap();
    assert!(result.status.success());
    assert!(String::from_utf8_lossy(&result.stdout).starts_with("flaccompagnon "));
}

#[test]
fn reports_saved_from_relative_targets_use_absolute_paths_even_when_reusing_legacy_rows() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path().join("Album");
    let track = album.join("track.wav");
    let destination = dir.path().join("report.json");
    std::fs::create_dir(&album).unwrap();
    silent_audio(&track);
    let run_relative = || {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(dir.path())
            .args(["--json", "report.json", "./Album"])
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        result
    };

    let assert_paths = |saved: &flaccompagnon_core::FolderReport| {
        let root = Path::new(&saved.root);
        let source = Path::new(&saved.files[0].path);
        assert!(root.is_absolute());
        assert!(source.is_absolute());
        assert_eq!(root.canonicalize().unwrap(), album.canonicalize().unwrap());
        assert_eq!(
            source.canonicalize().unwrap(),
            track.canonicalize().unwrap()
        );
    };
    run_relative();
    let mut legacy = report::read_json(&destination).unwrap();
    assert_paths(&legacy);
    legacy.root = "Album".into();
    legacy.files[0].path = "Album/track.wav".into();
    report::write_json(&destination, &legacy).unwrap();

    let result = run_relative();
    assert!(String::from_utf8_lossy(&result.stderr).contains("Reusing "));
    assert_paths(&report::read_json(&destination).unwrap());
}

#[test]
fn per_album_report_uses_the_folder_name_when_scanning_the_working_directory() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path().join("Album");
    std::fs::create_dir(&album).unwrap();
    silent_audio(&album.join("track.wav"));
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .current_dir(&album)
        .args(["--json-layout", "album", "."])
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert!(album.join("Album.json").is_file());
    assert!(!album.join(".json").exists());
}

#[test]
fn json_destination_cannot_replace_audio_even_with_force() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.wav");
    silent_audio(&audio);
    let original = std::fs::read(&audio).unwrap();
    let result = run(&["--json", audio.to_str().unwrap(), "--force"], &audio);
    assert_eq!(result.status.code(), Some(2));
    assert_eq!(std::fs::read(&audio).unwrap(), original);
}

#[cfg(unix)]
#[test]
fn json_destination_cannot_follow_a_symlink_even_with_force() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.wav");
    let destination = dir.path().join("report.json");
    silent_audio(&audio);
    let original = std::fs::read(&audio).unwrap();
    std::os::unix::fs::symlink(&audio, &destination).unwrap();
    let result = run(
        &["--json", destination.to_str().unwrap(), "--force"],
        &audio,
    );
    assert_eq!(result.status.code(), Some(1));
    assert!(!String::from_utf8_lossy(&result.stderr).contains("Analyzing "));
    assert_eq!(std::fs::read(&audio).unwrap(), original);
}

#[test]
fn reused_results_still_update_an_export_when_the_requested_files_change() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("first.wav");
    let second = dir.path().join("second.wav");
    let destination = dir.path().join("report.json");
    silent_audio(&first);
    silent_audio(&second);
    let options = ["--json", destination.to_str().unwrap()];
    assert!(run(&options, dir.path()).status.success());
    let result = run(&options, &first);
    assert!(result.status.success());
    assert!(String::from_utf8_lossy(&result.stderr).contains("Reusing "));
    let saved = report::read_json(&destination).unwrap();
    assert_eq!(saved.files.len(), 1);
    assert_eq!(saved.files[0].path, first.to_string_lossy());
}

#[test]
fn oversized_unrelated_json_does_not_prevent_audio_analysis() {
    let dir = tempfile::tempdir().unwrap();
    let audio = dir.path().join("track.wav");
    silent_audio(&audio);
    std::fs::File::create(dir.path().join("large.json"))
        .unwrap()
        .set_len(report::MAX_JSON_BYTES + 1)
        .unwrap();
    let result = run(&["-a", "flac-md5"], &audio);
    assert!(result.status.success());
}

#[test]
fn saved_results_are_reused_until_force_or_audio_changes() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path().join("Album");
    std::fs::create_dir(&album).unwrap();
    let audio = album.join("track.wav");
    silent_audio(&audio);
    let first = run(&["--json-layout", "album"], &album);
    assert!(first.status.success());
    assert!(first.stdout.is_empty());
    let report_path = album.join("Album.json");
    let saved = std::fs::read(&report_path).unwrap();
    let second = run(&["--json-layout", "album"], &album);
    assert!(second.status.success());
    assert!(String::from_utf8_lossy(&second.stderr).contains("Reusing"));
    assert!(!String::from_utf8_lossy(&second.stderr).contains("Analyzing"));
    assert_eq!(saved, std::fs::read(&report_path).unwrap());
    let forced = run(
        &["--json-layout", "album", "--force", "--show-results"],
        &album,
    );
    assert!(forced.status.success());
    assert!(String::from_utf8_lossy(&forced.stderr).contains("Analyzing"));
    assert!(String::from_utf8_lossy(&forced.stdout).contains("Authenticity:"));
    use std::io::Write;
    std::fs::OpenOptions::new()
        .append(true)
        .open(&audio)
        .unwrap()
        .write_all(&[0, 0])
        .unwrap();
    let changed = run(&["--json-layout", "album"], &album);
    assert!(String::from_utf8_lossy(&changed.stderr).contains("Analyzing"));
}

#[test]
fn artist_layout_splits_albums_and_groups_disc_folders() {
    let dir = tempfile::tempdir().unwrap();
    let artist = dir.path().join("Artist");
    for folder in ["Album A/CD1", "Album A/CD2", "Album B"] {
        let path = artist.join(folder);
        std::fs::create_dir_all(&path).unwrap();
        silent_audio(&path.join("track.wav"));
    }
    let output = run(&["--json-layout", "artist"], &artist);
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    for (name, count) in [("Album A", 2), ("Album B", 1)] {
        let report = report::parse_json(
            &std::fs::read_to_string(artist.join(format!("{name}.json"))).unwrap(),
        )
        .unwrap();
        assert_eq!(report.files.len(), count);
    }
}

#[test]
fn album_layouts_collect_all_tracks_from_directory_aliases_in_one_report() {
    let dir = tempfile::tempdir().unwrap();
    let artist = dir.path();
    let album = artist.join("Album");
    std::fs::create_dir_all(album.join("Disc 1")).unwrap();
    silent_audio(&album.join("first.wav"));
    silent_audio(&album.join("second.wav"));
    for (layout, report_path) in [
        ("album", album.join("Album.json")),
        ("artist", artist.join("Album.json")),
    ] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(artist)
            .args([
                "--json-layout",
                layout,
                "Album/first.wav",
                "Album/Disc 1/../../Album/second.wav",
                "Album/Disc 1/../../Album",
            ])
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let saved = report::read_json(&report_path).unwrap();
        let names: Vec<_> = saved
            .files
            .iter()
            .map(|row| row.file_name.as_str())
            .collect();
        assert_eq!(names, ["first.wav", "second.wav"]);
    }
}

#[test]
fn malformed_destination_requires_force() {
    let dir = tempfile::tempdir().unwrap();
    silent_audio(&dir.path().join("track.wav"));
    let output = dir.path().join("report.json");
    std::fs::write(&output, "garbage").unwrap();
    let result = run(&["--json", output.to_str().unwrap()], dir.path());
    assert!(!result.status.success());
    assert_eq!(std::fs::read_to_string(&output).unwrap(), "garbage");
    let result = run(&["--json", output.to_str().unwrap(), "--force"], dir.path());
    assert!(result.status.success());
}

#[test]
fn selected_results_follow_progress_without_repeating_the_file_path() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let audio = dir.path().join("track.wav");
    silent_audio(&audio);
    let result = run(&["--analysis", "flac-md5"], &audio);
    assert!(result.status.success());
    let results = String::from_utf8_lossy(&result.stdout);
    let progress = String::from_utf8_lossy(&result.stderr);
    let path = audio.to_string_lossy();
    assert_eq!(results.trim(), "FLAC MD5: N/A");
    assert!(
        !results.contains(path.as_ref()),
        "results repeat the progress path"
    );
    assert_eq!(progress.matches(path.as_ref()).count(), 1);
}

#[test]
fn selected_analyses_with_json_fail_before_scanning_or_changing_reports() {
    let dir = tempfile::tempdir().expect("directory");
    let report = dir.path().join("report.json");
    std::fs::write(&report, b"existing report").expect("report fixture");
    for options in [
        vec!["--json", "report.json"],
        vec!["-j", "new.json"],
        vec!["--json-layout", "album"],
        vec!["--json-layout=artist"],
    ] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .current_dir(dir.path())
            .args(["--force", "-a", "loudness,phase"])
            .args(options)
            .arg("missing-audio.flac")
            .output()
            .expect("CLI");
        assert_eq!(result.status.code(), Some(2));
        assert!(result.stdout.is_empty());
        let error = String::from_utf8_lossy(&result.stderr);
        assert!(error.contains("JSON reports require all analyses"));
        assert!(!error.contains("Analyzing ") && !error.contains("Finding audio files"));
        assert_eq!(
            std::fs::read(&report).expect("untouched report"),
            b"existing report"
        );
        assert_eq!(std::fs::read_dir(dir.path()).expect("directory").count(), 1);
    }
}

#[test]
fn parallel_scan_keeps_cached_and_new_rows_in_order_and_reports_errors() {
    let dir = tempfile::tempdir().unwrap();
    let album = dir.path();
    let path = album.join("report.json");
    silent_audio(&album.join("02 cached.wav"));
    let scan = || run(&["--json", path.to_str().unwrap(), "--show-results"], album);
    assert!(scan().status.success());
    silent_audio(&album.join("01 new.wav"));
    std::fs::write(album.join("03 damaged.wav"), b"broken").unwrap();
    let result = scan();
    assert!(!result.status.success());
    let log = String::from_utf8_lossy(&result.stderr);
    assert_eq!(log.matches("Reusing ").count(), 1, "{log}");
    assert_eq!(log.matches("Analyzing ").count(), 2, "{log}");
    assert!(log.contains("[3/3]"), "{log}");
    let files = report::read_json(&path).unwrap().files;
    assert_eq!(
        files
            .iter()
            .map(|f| f.file_name.as_str())
            .collect::<Vec<_>>(),
        ["01 new.wav", "02 cached.wav", "03 damaged.wav"]
    );
    assert!(files[0].error.is_none() && files[1].error.is_none());
    assert!(files[2].error.is_some());
    let output = String::from_utf8_lossy(&result.stdout);
    let at = |name| output.find(name).unwrap();
    assert!(at("01 new.wav") < at("02 cached.wav"));
    assert!(at("02 cached.wav") < at("03 damaged.wav"));
}
