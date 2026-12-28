use super::*;

#[test]
fn the_batch_follows_the_table_order_and_ignores_duplicate_paths() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("First.flac");
    let last = root.path().join("Last.flac");
    let paths = spectrogram_inputs(&[&last, &first, &last].map(|path| path.display().to_string()));
    let mut names = Vec::new();
    let summary = render_batch(
        &paths,
        Default::default(),
        Default::default(),
        None,
        &|| false,
        |p| {
            names.push(p.file);
        },
    );
    assert_eq!(summary.total, 2);
    assert_eq!(names, ["Last.flac", "First.flac"]);
}

#[test]
fn a_failed_png_export_marks_the_current_preview_unavailable() {
    use std::sync::{Arc, Mutex};
    use tauri::ipc::InvokeResponseBody::Json;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Missing.flac");
    let messages = Arc::new(Mutex::new(Vec::new()));
    let captured = Arc::clone(&messages);
    let channel = Channel::new(move |message| {
        captured.lock().unwrap().push(message);
        Ok(())
    });
    let summary = render_batch(
        &[path],
        Default::default(),
        Default::default(),
        Some(&channel),
        &|| false,
        |_| {},
    );
    assert_eq!(summary.failed, 1);
    assert!(
        matches!(messages.lock().unwrap().as_slice(), [Json(start), Json(unavailable)]
        if start.contains("Missing.flac") && unavailable.contains("\"unavailable\":true"))
    );
}

#[test]
fn batch_reports_missing_and_unrenderable_tracks_and_only_successful_folders() {
    let root = tempfile::tempdir().unwrap();
    let album = root.path().join("album");
    let disc = album.join("Disc 2");
    let blocked = root.path().join("blocked");
    std::fs::create_dir_all(&disc).unwrap();
    std::fs::create_dir(&blocked).unwrap();
    let missing = album.join("Missing.flac");
    let malformed = album.join("Damaged.flac");
    let valid = disc.join("Valid.flac");
    let unwritable = blocked.join("Valid.flac");
    let audio = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    std::fs::write(&malformed, b"not a FLAC").unwrap();
    std::fs::write(&valid, audio).unwrap();
    std::fs::write(&unwritable, audio).unwrap();
    std::fs::write(blocked.join("spectrograms"), b"keep").unwrap();

    let paths = spectrogram_inputs(&[
        malformed.to_string_lossy().into_owned(),
        missing.to_string_lossy().into_owned(),
        unwritable.to_string_lossy().into_owned(),
        valid.to_string_lossy().into_owned(),
    ]);
    let summary = render_batch(
        &paths,
        Default::default(),
        Default::default(),
        None,
        &|| false,
        |_| {},
    );

    assert_eq!(
        (summary.total, summary.rendered, summary.failed),
        (4, 1, 3),
        "{:?}",
        summary.errors
    );
    assert!(summary.errors.iter().any(|error| {
        error.contains(missing.to_str().unwrap()) && error.contains("Cannot access the audio file")
    }));
    assert!(summary.errors.iter().any(|error| {
        error.contains(malformed.to_str().unwrap())
            && error.contains("Cannot render the spectrogram")
    }));
    assert!(summary.errors.iter().any(|error| {
        error.contains(unwritable.to_str().unwrap())
            && error.contains("Cannot prepare the output folder")
    }));
    let output = disc.join("spectrograms");
    assert_eq!(summary.spectrogram_dirs, [output.to_string_lossy()]);
    assert!(std::fs::read(output.join("Valid.png"))
        .unwrap()
        .starts_with(b"\x89PNG\r\n\x1a\n"));
    assert_eq!(
        std::fs::read_dir(album.join("spectrograms"))
            .unwrap()
            .count(),
        0
    );
}

#[test]
fn cancelling_a_spectrogram_batch_keeps_finished_pngs_and_reports_the_interruption() {
    let root = tempfile::tempdir().unwrap();
    let paths = [root.path().join("01.flac"), root.path().join("02.flac")];
    let track = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    for path in &paths {
        std::fs::write(path, track).unwrap();
    }
    let output = root.path().join("spectrograms");
    let first = output.join("01.png");

    let summary = render_batch(
        &paths,
        Default::default(),
        Default::default(),
        None,
        &|| first.is_file(),
        |_| {},
    );
    assert_eq!((summary.total, summary.rendered, summary.failed), (2, 1, 0));
    assert!(summary.cancelled);
    assert!(first.is_file());
    assert!(!output.join("02.png").exists());
}

#[test]
fn a_listed_track_replaced_by_a_folder_does_not_render_its_contents() {
    let root = tempfile::tempdir().unwrap();
    let replacement = root.path().join("track.flac");
    std::fs::create_dir(&replacement).unwrap();
    std::fs::write(
        replacement.join("unlisted.flac"),
        include_bytes!(
            "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
        ),
    )
    .unwrap();

    let paths = spectrogram_inputs(&[replacement.to_string_lossy().into_owned()]);
    let summary = render_batch(
        &paths,
        Default::default(),
        Default::default(),
        None,
        &|| false,
        |_| {},
    );
    assert_eq!((summary.total, summary.rendered, summary.failed), (1, 0, 1));
    assert!(summary.errors[0].contains("not a regular file"));
    assert!(!replacement.join("spectrograms").exists());
}

#[test]
fn long_homonymous_track_names_can_both_be_rendered() {
    let root = tempfile::tempdir().unwrap();
    let stem = "a".repeat(250);
    let paths = [
        root.path().join(format!("{stem}.flac")),
        root.path().join(format!("{stem}.wav")),
    ];
    let audio = include_bytes!(
        "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
    );
    for path in &paths {
        std::fs::write(path, audio).unwrap();
    }

    let summary = render_batch(
        &paths,
        Default::default(),
        Default::default(),
        None,
        &|| false,
        |_| {},
    );

    assert_eq!(summary.rendered, 2, "{:?}", summary.errors);
    let images = std::fs::read_dir(root.path().join("spectrograms"))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert_eq!(images.len(), 2);
    for image in images {
        assert!(std::fs::read(image.path())
            .unwrap()
            .starts_with(b"\x89PNG\r\n\x1a\n"));
    }
}
