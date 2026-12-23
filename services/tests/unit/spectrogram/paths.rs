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
