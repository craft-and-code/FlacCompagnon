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
    assert!(matching_images(&track, None, SPECTROGRAMS)
        .unwrap()
        .is_empty());

    fs::write(folder.join("My Track.png"), SIGNATURE).unwrap();
    fs::write(folder.join("my-track_spectrum_v01.png"), SIGNATURE).unwrap();
    assert_eq!(
        matching_images(&track, None, SPECTROGRAMS).unwrap(),
        ["My Track.png"]
    );
    assert!(!opening_views(&track, "my-track", true).1);
}

#[test]
fn legacy_spectra_are_available_beside_editable_views_without_replacing_the_live_view() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("02 Devil’s Daughter.flac");
    let legacy = root.path().join(LEGACY_SPECTRA);
    fs::create_dir(&legacy).unwrap();
    fs::write(legacy.join("02 Devil’s Daughter.png"), SIGNATURE).unwrap();
    fs::write(legacy.join("cover.png"), SIGNATURE).unwrap();
    assert_eq!(
        matching_images(&track, None, LEGACY_SPECTRA).unwrap(),
        ["02 Devil’s Daughter.png"]
    );
    assert!(opening_views(&track, "02-devil-s-daughter", true).1);
    let version = save(&track, "02-devil-s-daughter_waveform_note", SIGNATURE).unwrap();
    let assets = associated_images(&track, "02-devil-s-daughter").unwrap();
    assert_eq!(assets.len(), 2);
    assert_eq!(assets[0].folder, SPECTROGRAMS);
    assert_eq!(assets[0].name, version);
    assert_eq!(assets[1].folder, LEGACY_SPECTRA);
    assert_eq!(assets[1].name, "02 Devil’s Daughter.png");
}
