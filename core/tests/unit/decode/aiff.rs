use super::*;
use std::io::Write;

const FRAMES: u32 = 1000;

/// Stereo 16-bit AIFF whose left sample at frame `i` is `i` and right is `-i`,
/// so both the length and the last decoded values are known by construction.
fn aiff(declared_frames: u32, stored_frames: u32, trailing: &[u8]) -> Vec<u8> {
    let mut comm = Vec::new();
    comm.extend(2_u16.to_be_bytes());
    comm.extend(declared_frames.to_be_bytes());
    comm.extend(16_u16.to_be_bytes());
    // 44100 Hz as an 80-bit IEEE extended float.
    comm.extend([0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]);
    let mut sound = vec![0; 8];
    for i in 0..stored_frames as i16 {
        sound.extend(i.to_be_bytes());
        sound.extend((-i).to_be_bytes());
    }
    let mut body = b"AIFF".to_vec();
    for (kind, data) in [(b"COMM", &comm), (b"SSND", &sound)] {
        body.extend(kind);
        body.extend((data.len() as u32).to_be_bytes());
        body.extend(data);
    }
    body.extend(trailing);
    let mut file = b"FORM".to_vec();
    file.extend((body.len() as u32).to_be_bytes());
    file.extend(body);
    file
}

fn write(bytes: &[u8]) -> tempfile::NamedTempFile {
    let mut file = tempfile::Builder::new().suffix(".aiff").tempfile().unwrap();
    file.write_all(bytes).unwrap();
    file
}

fn decode(bytes: &[u8]) -> Result<(u64, Vec<f32>), AnalysisError> {
    let file = write(bytes);
    let mut samples = Vec::new();
    let (_, frames) = crate::decode::visit_pcm(
        file.path(),
        &mut |chunk| {
            samples.extend_from_slice(chunk);
            Ok(())
        },
        &|| false,
    )?;
    Ok((frames, samples))
}

fn assert_exact_audio(frames: u64, samples: &[f32]) {
    assert_eq!(frames, u64::from(FRAMES));
    assert_eq!(samples.len(), FRAMES as usize * 2);
    let last = f32::from(FRAMES as i16 - 1) / 32768.0;
    assert_eq!(&samples[samples.len() - 2..], &[last, -last]);
}

#[test]
fn aiff_with_sound_chunk_last_is_not_reported_incomplete() {
    let (frames, samples) = decode(&aiff(FRAMES, FRAMES, &[])).unwrap();
    assert_exact_audio(frames, &samples);
}

#[test]
fn aiff_chunk_after_sound_data_is_not_decoded_as_audio() {
    let mut id3 = b"ID3 ".to_vec();
    id3.extend(10_u32.to_be_bytes());
    id3.extend(b"ID3\x04\0\0\0\0\0\0");
    let (frames, samples) = decode(&aiff(FRAMES, FRAMES, &id3)).unwrap();
    assert_exact_audio(frames, &samples);
}

#[test]
fn aiff_declared_length_comes_from_comm() {
    let file = write(&aiff(FRAMES, FRAMES, &[]));
    let probed = crate::decode::probe::probe(file.path(), false).unwrap();
    assert_eq!(probed.params.n_frames, Some(u64::from(FRAMES)));
}

#[test]
fn aiff_with_fewer_stored_than_declared_frames_is_still_refused() {
    assert!(decode(&aiff(FRAMES, FRAMES - 100, &[])).is_err());
    // A copy cut short without rewriting any chunk size.
    let whole = aiff(FRAMES, FRAMES, &[]);
    assert!(decode(&whole[..whole.len() - 400]).is_err());
}

#[test]
fn aiff_chunk_garbage_is_refused_without_panicking() {
    let whole = aiff(FRAMES, FRAMES, &[]);
    for cut in [12, 16, 20, 30, 45] {
        let file = write(&whole[..cut]);
        assert!(sound_extent(file.path()).is_err(), "cut at {cut}");
    }
    let mut short_comm = whole.clone();
    short_comm[16..20].copy_from_slice(&4_u32.to_be_bytes());
    let file = write(&short_comm);
    assert!(sound_extent(file.path()).is_err());
    let file = write(b"RIFF\0\0\0\0WAVE");
    assert_eq!(sound_extent(file.path()).unwrap(), None);
}
