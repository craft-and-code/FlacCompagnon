use super::*;
#[test]
fn views_cannot_escape_the_track_folder_or_overwrite_a_previous_version() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("song.flac");
    assert!(save(&track, "../outside", SIGNATURE).is_err());
    assert!(save(&track, "song_fft", b"garbage").is_err());
    assert!(!root.path().join("spectrograms").exists());
    for name in ["song_fft_v01.png", "song_fft_v02.png"] {
        assert_eq!(save(&track, "song_fft", SIGNATURE).unwrap(), name);
    }
    assert_eq!(candidates(&track, "song").unwrap().len(), 2);
    assert!(candidates(&track, "other").unwrap().is_empty());
}

#[test]
fn a_saved_spectrogram_skips_the_fast_transform_for_its_track() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("My Track.flac");
    let folder = root.path().join("spectrograms");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("Another Track.png"), SIGNATURE).unwrap();
    assert_eq!(
        opening_views(&track, "my-track", true),
        (Some(vec![]), true)
    );
    assert!(matching_images(&track, None).unwrap().is_empty());

    fs::write(folder.join("My Track.png"), SIGNATURE).unwrap();
    fs::write(folder.join("my-track_spectrum_v01.png"), SIGNATURE).unwrap();
    assert_eq!(matching_images(&track, None).unwrap(), ["My Track.png"]);
    assert!(!opening_views(&track, "my-track", true).1);
}
