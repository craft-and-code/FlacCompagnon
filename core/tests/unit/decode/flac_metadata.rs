use super::*;
use std::io::Cursor;

/// A metadata chain written by hand from RFC 9639 section 8: marker, then
/// `(last flag | type, 24-bit length, body)` blocks.
fn chain(blocks: &[(u8, usize)], audio: usize) -> Vec<u8> {
    let mut bytes = b"fLaC".to_vec();
    for (i, &(kind, length)) in blocks.iter().enumerate() {
        let last = if i + 1 == blocks.len() { 0x80 } else { 0 };
        bytes.push(kind | last);
        bytes.extend_from_slice(&u32::try_from(length).unwrap().to_be_bytes()[1..]);
        bytes.resize(bytes.len() + length, 0);
    }
    bytes.resize(bytes.len() + audio, 0xff);
    bytes
}

fn offset(bytes: &[u8]) -> Option<u64> {
    metadata_bytes(&mut Cursor::new(bytes), bytes.len() as u64)
}

#[test]
fn cover_art_and_padding_are_not_audio() {
    // STREAMINFO (34 bytes), a 100 kB PICTURE, 8 kB of padding.
    let file = chain(&[(0, 34), (6, 100_000), (1, 8_192)], 5_000);
    assert_eq!(offset(&file), Some(file.len() as u64 - 5_000));
}

#[test]
fn malformed_metadata_chains_are_refused_without_panicking() {
    let good = chain(&[(0, 34), (6, 1_000)], 100);
    assert_eq!(offset(b""), None);
    assert_eq!(offset(b"RIFF\0\0\0\0"), None, "another container");
    for cut in 0..good.len() - 100 {
        assert_eq!(offset(&good[..cut]), None, "truncated at {cut}");
    }
    // A block that claims 16 MB in a 1 kB file.
    let mut lying = good.clone();
    lying[5..8].copy_from_slice(&[0xff; 3]);
    assert_eq!(offset(&lying), None);
    // No block ever sets the last flag.
    let mut endless = b"fLaC".to_vec();
    endless.resize(400, 0);
    assert_eq!(offset(&endless), None);
}
