use super::*;
use flacenc::component::BitRepr;
use flacenc::error::Verify;
use md5::{Digest, Md5};

/// A small 16-bit stereo FLAC with its STREAMINFO MD5 zeroed, plus the MD5
/// the FLAC format defines for its samples, computed here from the integers
/// themselves (interleaved, little-endian, two bytes each) — not by the code
/// under test.
fn unsigned_flac(dir: &Path) -> (std::path::PathBuf, [u8; 16]) {
    let frames = 4096 + 777;
    let mut samples = Vec::with_capacity(frames * 2);
    for t in 0..frames as i32 {
        samples.push((t * 37 % 20_000) - 10_000);
        samples.push(-((t * 53 % 30_000) - 15_000));
    }
    let mut expected = Md5::new();
    for sample in &samples {
        expected.update((*sample as i16).to_le_bytes());
    }
    let config = flacenc::config::Encoder::default().into_verified().unwrap();
    let source = flacenc::source::MemSource::from_samples(&samples, 2, 16, 44_100);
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
fn writes_the_format_defined_md5_and_nothing_else() {
    let dir = tempfile::tempdir().unwrap();
    let (path, expected) = unsigned_flac(dir.path());
    let before = std::fs::read(&path).unwrap();

    assert_eq!(
        add_missing_md5(&path, &|| false).unwrap(),
        SignOutcome::Signed
    );

    let after = std::fs::read(&path).unwrap();
    assert_eq!(after.len(), before.len());
    assert_eq!(&after[26..42], &expected);
    assert_eq!(&after[..26], &before[..26]);
    assert_eq!(&after[42..], &before[42..]);
    // An independent decoder reads the same signature back.
    let reader = claxon::FlacReader::open(&path).unwrap();
    assert_eq!(reader.streaminfo().md5sum, expected);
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
