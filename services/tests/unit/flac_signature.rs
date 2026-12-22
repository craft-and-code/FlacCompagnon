use super::*;
use flacenc::component::BitRepr;
use flacenc::error::Verify;
use md5::{Digest, Md5};

/// A small 16-bit stereo FLAC with its STREAMINFO MD5 zeroed, plus the MD5
/// the FLAC format defines for its samples, computed here from the integers
/// themselves (interleaved, little-endian, two bytes each) — not by the code
/// under test.
fn unsigned_flac(dir: &Path) -> (std::path::PathBuf, [u8; 16]) {
    unsigned_flac_at_depth(dir, 16)
}

fn unsigned_flac_at_depth(dir: &Path, depth: usize) -> (std::path::PathBuf, [u8; 16]) {
    let frames = 4096 + 777;
    let mut samples = Vec::with_capacity(frames * 2);
    for t in 0..frames as i32 {
        samples.push(((t * 37 % 20_000) - 10_000) * (1 << (depth - 16)) + t % 7);
        samples.push(-((t * 53 % 30_000) - 15_000) * (1 << (depth - 16)) - t % 11);
    }
    let mut expected = Md5::new();
    for sample in &samples {
        expected.update(&sample.to_le_bytes()[..depth.div_ceil(8)]);
    }
    let mut config = flacenc::config::Encoder::default();
    config.block_size = 1024;
    let config = config.into_verified().unwrap();
    let source = flacenc::source::MemSource::from_samples(&samples, 2, depth, 44_100);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size).unwrap();
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).unwrap();
    let mut bytes = sink.as_slice().to_vec();
    bytes[8] = bytes[10];
    bytes[9] = bytes[11];
    bytes[26..42].fill(0);
    let path = dir.join("unsigned.flac");
    std::fs::write(&path, &bytes).unwrap();
    (path, expected.finalize().into())
}

#[test]
fn reencodes_the_frames_and_preserves_exact_pcm_and_tags() {
    let dir = tempfile::tempdir().unwrap();
    let comment = b"\x04\0\0\0test\x01\0\0\0\x14\0\0\0TITLE=Original title";
    let mut seek_point = [0; 18];
    seek_point[..8].fill(0xff);
    for depth in [16, 24] {
        let (path, expected) = unsigned_flac_at_depth(dir.path(), depth);
        let mut bytes = std::fs::read(&path).unwrap();
        let frames = bytes.split_off(42);
        bytes[4] &= 0x7f;
        bytes.extend_from_slice(&[4, 0, 0, comment.len() as u8]);
        bytes.extend_from_slice(comment);
        bytes.extend_from_slice(&[0x83, 0, 0, 18]);
        bytes.extend_from_slice(&seek_point);
        bytes.extend_from_slice(&frames);
        std::fs::write(&path, bytes).unwrap();
        let mut before = claxon::FlacReader::open(&path).unwrap();
        let expected_pcm = before.samples().collect::<Result<Vec<_>, _>>().unwrap();
        drop(before);

        assert_eq!(
            add_missing_md5(&path, &|| false).unwrap(),
            SignOutcome::Signed
        );

        let after = std::fs::read(&path).unwrap();
        assert_eq!(&after[26..42], &expected);
        assert_eq!(after[42], 0x84);
        assert_eq!(&after[46..46 + comment.len()], comment);
        assert_ne!(&after[46 + comment.len()..], frames);
        let mut reader = claxon::FlacReader::open(&path).unwrap();
        assert_eq!(reader.streaminfo().bits_per_sample, depth as u32);
        assert_eq!(reader.streaminfo().sample_rate, 44100);
        assert_eq!(reader.streaminfo().channels, 2);
        assert_eq!(reader.streaminfo().md5sum, expected);
        assert_eq!(
            reader.samples().collect::<Result<Vec<_>, _>>().unwrap(),
            expected_pcm
        );
    }
}

#[test]
fn reencoding_preserves_multivalue_tags_and_both_embedded_covers() {
    use lofty::config::{ParseOptions, WriteOptions};
    use lofty::file::AudioFile;
    use lofty::flac::FlacFile;
    use lofty::ogg::{OggPictureStorage, VorbisComments};
    use lofty::picture::{MimeType, Picture, PictureType};
    use lofty::tag::TagExt;

    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let front = include_bytes!("../../../src-tauri/icons/32x32.png");
    let back = include_bytes!("../../../src-tauri/icons/128x128.png");
    let mut tag = VorbisComments::new();
    for (key, value) in [
        ("TITLE", "Après minuit"),
        ("ARTIST", "First artist"),
        ("ARTIST", "Second artist"),
        ("REPLAYGAIN_TRACK_GAIN", "-2.50 dB"),
        ("CUSTOM_FLAG", "valeur ①"),
    ] {
        tag.push(key.into(), value.into());
    }
    for (role, description, bytes) in [
        (PictureType::CoverFront, "recto", front.as_slice()),
        (PictureType::CoverBack, "verso", back.as_slice()),
    ] {
        let picture = Picture::unchecked(bytes.to_vec())
            .pic_type(role)
            .mime_type(MimeType::Png)
            .description(description)
            .build();
        tag.insert_picture(picture, None).unwrap();
    }
    tag.save_to_path(&path, WriteOptions::default()).unwrap();

    let read =
        || FlacFile::read_from(&mut File::open(&path).unwrap(), ParseOptions::new()).unwrap();
    let before = read();
    assert_eq!(before.pictures().len(), 2);
    assert_eq!(before.pictures()[0].0.data(), front);
    assert_eq!(before.pictures()[1].0.data(), back);

    assert_eq!(
        add_missing_md5(&path, &|| false).unwrap(),
        SignOutcome::Signed
    );

    let after = read();
    assert_eq!(after.vorbis_comments(), before.vorbis_comments());
    assert_eq!(after.pictures(), before.pictures());
    let visible = crate::tags::read_tags(&path).unwrap();
    assert_eq!(visible.title.as_deref(), Some("Après minuit"));
    assert_eq!(visible.pictures[0].picture_type, "CoverFront");
    assert_eq!(visible.pictures[1].picture_type, "CoverBack");
}

#[cfg(target_os = "macos")]
#[test]
fn reencoding_preserves_macos_extended_attributes() {
    use std::os::fd::AsRawFd;

    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let existing = File::open(&path).unwrap();
    let name = c"com.flaccompagnon.test-tag";
    let payload = b"library tag";
    // SAFETY: the name and readable payload are valid for this call.
    let result = unsafe {
        libc::fsetxattr(
            existing.as_raw_fd(),
            name.as_ptr(),
            payload.as_ptr().cast(),
            payload.len(),
            0,
            0,
        )
    };
    assert_eq!(result, 0, "{}", io::Error::last_os_error());
    drop(existing);

    assert_eq!(
        add_missing_md5(&path, &|| false).unwrap(),
        SignOutcome::Signed
    );

    let output = File::open(path).unwrap();
    let mut actual = [0; 11];
    // SAFETY: the name is NUL-terminated and the output buffer is writable.
    let count = unsafe {
        libc::fgetxattr(
            output.as_raw_fd(),
            name.as_ptr(),
            actual.as_mut_ptr().cast(),
            actual.len(),
            0,
            0,
        )
    };
    assert_eq!(count, payload.len() as isize);
    assert_eq!(&actual, payload);
}

#[test]
fn a_file_that_already_has_a_signature_is_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let mut bytes = std::fs::read(&path).unwrap();
    // A wrong signature is evidence of damage; it must never be replaced.
    bytes[26..42].fill(0xab);
    std::fs::write(&path, &bytes).unwrap();

    assert_eq!(
        add_missing_md5(&path, &|| false).unwrap(),
        SignOutcome::AlreadySigned
    );
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
}

#[test]
fn a_damaged_file_is_not_signed() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let bytes = std::fs::read(&path).unwrap();
    let truncated = &bytes[..bytes.len() - 300];
    std::fs::write(&path, truncated).unwrap();

    assert!(matches!(
        add_missing_md5(&path, &|| false),
        Err(SignError::Damaged(_))
    ));
    assert_eq!(std::fs::read(&path).unwrap(), truncated);
}

#[test]
fn other_files_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fake.flac");
    std::fs::write(&path, b"RIFF....WAVEfmt not a flac file at all, padding").unwrap();
    assert!(matches!(
        add_missing_md5(&path, &|| false),
        Err(SignError::NotFlac)
    ));
}

#[test]
fn cancelling_leaves_the_file_unchanged() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let before = std::fs::read(&path).unwrap();
    assert!(matches!(
        add_missing_md5(&path, &|| true),
        Err(SignError::Cancelled)
    ));
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[test]
fn cancelling_after_staging_preserves_the_original_and_discards_the_temporary_file() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let before = std::fs::read(&path).unwrap();
    let checks = std::cell::Cell::new(0);
    assert!(matches!(
        add_missing_md5(&path, &|| {
            checks.set(checks.get() + 1);
            checks.get() == 5
        }),
        Err(SignError::Cancelled)
    ));
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn an_edit_during_the_final_cancellation_check_is_not_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let (path, _) = unsigned_flac(dir.path());
    let checks = std::cell::Cell::new(0);
    add_missing_md5(&path, &|| {
        checks.set(checks.get() + 1);
        false
    })
    .unwrap();
    let final_check = checks.replace(0);
    let (path, _) = unsigned_flac(dir.path());
    let mut edited = std::fs::read(&path).unwrap();
    edited.extend_from_slice(b"external edit");
    assert!(matches!(
        add_missing_md5(&path, &|| {
            checks.set(checks.get() + 1);
            if checks.get() == final_check {
                std::fs::write(&path, &edited).unwrap();
            }
            false
        }),
        Err(SignError::Changed)
    ));
    assert_eq!(std::fs::read(&path).unwrap(), edited);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}
