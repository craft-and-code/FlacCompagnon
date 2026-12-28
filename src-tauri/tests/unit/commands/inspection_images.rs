use super::*;
use crate::playback::fixtures;
use std::fs;

const PNG: &[u8] = include_bytes!("../../../icons/32x32.png");

#[test]
fn saving_a_view_verifies_the_source_before_creating_a_png() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("track.wav");
    fixtures::float_sine(&path, 0.1);
    let (source, overview) =
        flaccompagnon_core::inspection::Source::open(&path, None, &|| false).unwrap();
    let state = Inspection::default();
    state.begin(1, path.clone()).unwrap();
    state
        .publish(1, (std::sync::Arc::new(source), overview))
        .unwrap();
    let session = state.session(1).unwrap();

    std::fs::write(path, b"replacement").unwrap();
    assert_eq!(
        save_verified_view(&session, "track_waveform", PNG),
        Err(flaccompagnon_core::inspection::SOURCE_CHANGED.into())
    );
    assert!(!root.path().join(SPECTROGRAMS).exists());
}

#[test]
fn views_cannot_escape_the_track_folder_or_overwrite_a_previous_version() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("song.flac");
    assert!(save(&track, "../outside", PNG, &|| false).is_err());
    assert!(save(&track, "song_fft", b"garbage", &|| false).is_err());
    assert!(save(&track, "song_fft", &PNG[..8], &|| false).is_err());
    assert!(!root.path().join("spectrograms").exists());
    for name in ["song_fft_v01.png", "song_fft_v02.png"] {
        assert_eq!(save(&track, "song_fft", PNG, &|| false).unwrap(), name);
    }
    let batch = batch_image_name(&track);
    assert_eq!(candidates(&track, "song", &batch).unwrap().len(), 2);
    assert!(candidates(&track, "other", &batch).unwrap().is_empty());
}

#[test]
fn a_saved_spectrogram_skips_the_table_transform_but_allows_explicit_live_views() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("My Track.flac");
    let folder = root.path().join("spectrograms");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("Another Track.png"), PNG).unwrap();
    assert_eq!(
        opening_views(&track, "my-track", true),
        (Some(vec![]), true)
    );
    let batch = batch_image_name(&track);
    assert!(matching_images(&track, None, SPECTROGRAMS, &batch)
        .unwrap()
        .is_empty());

    fs::write(folder.join("My Track.png"), PNG).unwrap();
    fs::write(folder.join("my-track_spectrum_v01.png"), PNG).unwrap();
    assert_eq!(
        matching_images(&track, None, SPECTROGRAMS, &batch).unwrap(),
        ["My Track.png"]
    );
    assert!(!opening_views(&track, "my-track", true).1);
    assert_eq!(
        opening_views(&track, "my-track", true).0.unwrap(),
        ["my-track_spectrum_v01.png"]
    );
    assert!(opening_views(&track, "my-track", false).1);
}

#[test]
fn a_truncated_annotated_png_does_not_replace_the_live_preview() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("Track.flac");
    let folder = root.path().join(SPECTROGRAMS);
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("track_spectrum_v01.png"), &PNG[..8]).unwrap();
    assert_eq!(opening_views(&track, "track", true), (Some(vec![]), true));
    assert!(
        associated_images(&track, "track", &batch_image_name(&track))
            .unwrap()
            .is_empty()
    );

    fs::write(folder.join("track_spectrum_v02.png"), PNG).unwrap();
    assert_eq!(
        opening_views(&track, "track", true),
        (Some(vec!["track_spectrum_v02.png".into()]), false)
    );
}

#[test]
fn legacy_spectra_are_available_beside_editable_views_without_replacing_the_live_view() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("02 Devil’s Daughter.flac");
    let legacy = root.path().join(LEGACY_SPECTRA);
    fs::create_dir(&legacy).unwrap();
    fs::write(legacy.join("02 Devil’s Daughter.png"), PNG).unwrap();
    fs::write(legacy.join("cover.png"), PNG).unwrap();
    assert_eq!(
        matching_images(&track, None, LEGACY_SPECTRA, &batch_image_name(&track)).unwrap(),
        ["02 Devil’s Daughter.png"]
    );
    assert!(opening_views(&track, "02-devil-s-daughter", true).1);
    let version = save(&track, "02-devil-s-daughter_waveform_note", PNG, &|| false).unwrap();
    let assets =
        associated_images(&track, "02-devil-s-daughter", &batch_image_name(&track)).unwrap();
    assert_eq!(assets.len(), 2);
    assert_eq!(assets[0].folder, SPECTROGRAMS);
    assert_eq!(assets[0].name, version);
    assert_eq!(assets[1].folder, LEGACY_SPECTRA);
    assert_eq!(assets[1].name, "02 Devil’s Daughter.png");
}

#[test]
fn cancelling_after_staging_leaves_no_version_or_partial_png() {
    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("track.wav");
    let checks = std::cell::Cell::new(0);
    let cancelled = || {
        checks.set(checks.get() + 1);
        checks.get() > 1
    };
    assert_eq!(
        save(&track, "track_waveform", PNG, &cancelled),
        Err(SOURCE_CHANGED.into())
    );
    assert!(candidates(&track, "track", &batch_image_name(&track))
        .unwrap()
        .is_empty());
    assert_eq!(
        fs::read_dir(root.path().join(SPECTROGRAMS))
            .unwrap()
            .count(),
        0
    );
    assert_eq!(
        save(&track, "track_waveform", PNG, &|| false).unwrap(),
        "track_waveform_v01.png"
    );
}

#[test]
fn the_exact_batch_filename_takes_priority_only_when_its_png_header_is_valid() {
    use std::{
        fs::FileTimes,
        time::{Duration, UNIX_EPOCH},
    };

    let root = tempfile::tempdir().unwrap();
    let track = root.path().join("Track.wav");
    let folder = root.path().join(SPECTROGRAMS);
    fs::create_dir(&folder).unwrap();
    let exact = folder.join("Track.png");
    fs::write(&exact, PNG).unwrap();
    fs::OpenOptions::new()
        .write(true)
        .open(&exact)
        .unwrap()
        .set_times(FileTimes::new().set_modified(UNIX_EPOCH + Duration::from_secs(60)))
        .unwrap();
    let alias = folder.join("track.PNG");
    // On a case-insensitive filesystem the two spellings are the same file.
    let distinct = !alias.exists();
    if distinct {
        fs::write(&alias, PNG).unwrap();
    }
    let batch = batch_image_name(&track);
    assert_eq!(
        matching_images(&track, None, SPECTROGRAMS, &batch).unwrap(),
        ["Track.png"]
    );
    fs::write(exact, &PNG[..8]).unwrap();
    let matches = matching_images(&track, None, SPECTROGRAMS, &batch).unwrap();
    if distinct {
        assert_eq!(matches, ["track.PNG"]);
    } else {
        assert!(matches.is_empty());
    }
}

#[test]
fn the_preview_and_gallery_use_the_batch_name_for_the_requested_homonym() {
    let dir = tempfile::tempdir().unwrap();
    let first = dir.path().join("Intro.flac");
    let second = dir.path().join("intro.wav");
    fs::write(&first, []).unwrap();
    fs::write(&second, []).unwrap();
    let folder = dir.path().join(SPECTROGRAMS);
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("Intro.png"), PNG).unwrap();
    let batch = batch_image_name(&second);
    assert_eq!(batch, "intro (2).png");
    assert!(matching_images(&second, None, SPECTROGRAMS, &batch)
        .unwrap()
        .is_empty());
    fs::write(folder.join(&batch), PNG).unwrap();
    let images = associated_images(&second, "intro", &batch).unwrap();
    assert_eq!(images.len(), 1);
    assert_eq!(images[0].name, batch);
    assert_eq!(opening_views(&second, "intro", true), (Some(vec![]), false));
}
