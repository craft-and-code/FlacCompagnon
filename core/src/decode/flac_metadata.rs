//! How much of a FLAC file is audio, read from its metadata block headers.
//!
//! claxon hands back samples, not packets, so the fused FLAC path has no
//! encoded byte count of its own. The blocks before the first frame hold the
//! tags, padding and cover art; everything after them is audio.

#[cfg(not(target_arch = "wasm32"))]
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
#[cfg(not(target_arch = "wasm32"))]
use std::path::Path;

use super::{DecodeOutcome, PacketStats};

#[cfg(not(target_arch = "wasm32"))]
/// Packet totals for a decoded native FLAC of `size_bytes`. Empty (no audio
/// byte count) when the metadata chain does not fit the file.
pub(crate) fn flac_packet_stats(
    path: &Path,
    size_bytes: u64,
    outcome: &DecodeOutcome,
) -> PacketStats {
    let audio_bytes = File::open(path)
        .ok()
        .and_then(|mut file| metadata_bytes(&mut file, size_bytes))
        .map_or(0, |metadata| size_bytes - metadata);
    packet_stats(audio_bytes, outcome)
}

pub(crate) fn packet_stats(audio_bytes: u64, outcome: &DecodeOutcome) -> PacketStats {
    let frames = (outcome.duration_secs * f64::from(outcome.sample_rate)).round() as u64;
    if audio_bytes == 0 {
        return PacketStats::default();
    }
    PacketStats {
        frames,
        audio_bytes,
        untrimmed_frames: frames,
    }
}

/// Offset of the first audio frame: the `fLaC` marker plus every metadata
/// block. Always below `size_bytes`; `None` for anything else.
pub(crate) fn metadata_bytes(source: &mut (impl Read + Seek), size_bytes: u64) -> Option<u64> {
    let mut marker = [0; 4];
    source.read_exact(&mut marker).ok()?;
    if &marker != b"fLaC" {
        return None;
    }
    let mut offset = 4_u64;
    loop {
        // One flag bit (last block), seven of block type, 24 of length.
        let mut header = [0; 4];
        source.read_exact(&mut header).ok()?;
        let [kind, a, b, c] = header;
        offset = offset.checked_add(4 + u64::from(u32::from_be_bytes([0, a, b, c])))?;
        if offset >= size_bytes {
            return None;
        }
        if kind & 0x80 != 0 {
            return Some(offset);
        }
        source.seek(SeekFrom::Start(offset)).ok()?;
    }
}

#[cfg(test)]
#[path = "../../tests/unit/decode/flac_metadata.rs"]
mod tests;
