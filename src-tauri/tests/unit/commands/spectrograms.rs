use super::*;

#[test]
fn generated_folder_is_created_and_can_be_reused() {
    let root = tempfile::tempdir().unwrap();
    let directory = output_directory(root.path()).unwrap();
    assert!(directory.is_dir());
    assert_eq!(output_directory(root.path()).unwrap(), directory);
}

#[test]
fn an_existing_file_cannot_become_the_generated_folder() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("spectrograms");
    std::fs::write(&file, b"keep").unwrap();
    assert!(output_directory(root.path()).is_err());
    assert_eq!(std::fs::read(file).unwrap(), b"keep");
}

#[cfg(unix)]
#[test]
fn a_linked_spectrogram_folder_cannot_redirect_output() {
    let root = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let image = outside.path().join("track.png");
    std::fs::write(&image, b"keep").unwrap();
    std::os::unix::fs::symlink(outside.path(), root.path().join("spectrograms")).unwrap();
    assert!(output_directory(root.path()).is_err());
    assert_eq!(std::fs::read(image).unwrap(), b"keep");
}

#[cfg(unix)]
#[test]
fn a_dangling_spectrogram_folder_link_is_rejected() {
    let root = tempfile::tempdir().unwrap();
    let target = root.path().join("missing");
    std::os::unix::fs::symlink(&target, root.path().join("spectrograms")).unwrap();
    assert!(output_directory(root.path()).is_err());
    assert!(!target.exists());
}

#[test]
fn tracks_with_the_same_stem_get_distinct_spectrograms_in_each_folder() {
    let paths = [
        "album/Intro.flac",
        "album/intro.wav",
        "album/intro (2).flac",
        "album/intro.aiff",
        "other/intro.wav",
    ]
    .map(PathBuf::from);
    assert_eq!(
        output_names(&paths),
        [
            "Intro.png",
            "intro (3).png",
            "intro (2).png",
            "intro (4).png",
            "intro.png"
        ]
    );
}

#[test]
fn composed_and_decomposed_accents_cannot_overwrite_the_same_png() {
    let tracks = [
        "album/Café.flac",
        "album/Cafe\u{301}.wav",
        "album/CAFÉ (2).flac",
    ]
    .map(PathBuf::from);

    assert_eq!(
        output_names(&tracks),
        ["Café.png", "Cafe\u{301} (3).png", "CAFÉ (2).png"],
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

#[test]
fn shortening_a_spectrogram_filename_keeps_complete_utf8_characters() {
    let stem = "é".repeat(125);
    let tracks = [
        PathBuf::from(format!("{stem}.flac")),
        PathBuf::from(format!("{stem}.wav")),
    ];

    let names = output_names(&tracks);

    assert_eq!(
        names,
        [
            format!("{stem}.png"),
            format!("{} (2).png", "é".repeat(123))
        ]
    );
}

#[test]
fn rendering_only_one_homonymous_track_keeps_its_previous_output_name() {
    let root = tempfile::tempdir().unwrap();
    let first = root.path().join("track.flac");
    let second = root.path().join("track.wav");
    std::fs::write(&first, []).unwrap();
    std::fs::write(&second, []).unwrap();

    let together = output_plan(&[first, second.clone()], &|| false);
    let alone = output_plan(std::slice::from_ref(&second), &|| false);
    assert_eq!(together[1], (second.clone(), "track (2).png".to_string()));
    assert_eq!(alone, [together[1].clone()]);
}
