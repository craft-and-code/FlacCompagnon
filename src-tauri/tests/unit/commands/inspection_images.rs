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
