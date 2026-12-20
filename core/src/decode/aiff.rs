//! AIFF sound extent taken from COMM, not from the pinned demuxer.
//!
//! Symphonia 0.5.5 measures the SSND chunk's audio from its chunk size, which
//! also covers the 8-byte offset/block-size header in front of the samples.
//! It therefore declares and reads 8 bytes past the sound data: when SSND is
//! the last chunk the final read comes up short and the file is refused as
//! incomplete, and when another chunk follows (an `ID3 ` tag, a marker list)
//! that chunk's header is decoded as audio. COMM's `numSampleFrames` is the
//! count the format defines (Apple, "Audio Interchange File Format", 1989,
//! §Common Chunk), so it becomes both the declared length and a hard bound on
//! the packets.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use symphonia::core::errors::{Error as SymError, Result as SymResult};
use symphonia::core::formats::{
    Cue, FormatOptions, FormatReader, Packet, SeekMode, SeekTo, SeekedTo, Track,
};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::Metadata;

use crate::AnalysisError;

/// What COMM and SSND establish about the sound data.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct SoundExtent {
    /// COMM `numSampleFrames`.
    pub frames: u64,
    /// Bytes per sample frame for the uncompressed sample codings.
    pub frame_bytes: u64,
}

fn invalid() -> AnalysisError {
    AnalysisError::Decode("invalid AIFF chunk layout".into())
}

/// Read the sound extent of an AIFF/AIFC file. `None` means the file is not
/// AIFF, or uses a compressed coding whose bytes per frame are not fixed.
pub(super) fn sound_extent(path: &Path) -> Result<Option<SoundExtent>, AnalysisError> {
    let mut file = File::open(path)?;
    let mut header = [0; 12];
    if file.read_exact(&mut header).is_err()
        || &header[..4] != b"FORM"
        || !matches!(&header[8..], b"AIFF" | b"AIFC")
    {
        return Ok(None);
    }
    let length = (u64::from(u32::from_be_bytes([
        header[4], header[5], header[6], header[7],
    ])) + 8)
        .min(file.metadata()?.len());
    let (mut at, mut comm, mut has_sound) = (12_u64, None, false);
    while length.saturating_sub(at) >= 8 {
        file.seek(SeekFrom::Start(at))?;
        let mut chunk = [0; 8];
        file.read_exact(&mut chunk)?;
        let size = u64::from(u32::from_be_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]));
        match &chunk[..4] {
            b"COMM" => {
                let mut body = [0; 22];
                let wanted = if &header[8..] == b"AIFC" { 22 } else { 18 };
                if size < wanted as u64 {
                    return Err(invalid());
                }
                file.read_exact(&mut body[..wanted])
                    .map_err(|_| invalid())?;
                comm = Some(body);
            }
            b"SSND" if size >= 8 => has_sound = true,
            b"SSND" => return Err(invalid()),
            _ => {}
        }
        at = at.saturating_add(8 + size + (size & 1));
    }
    let Some(comm) = comm.filter(|_| has_sound) else {
        return Err(invalid());
    };
    let channels = u64::from(u16::from_be_bytes([comm[0], comm[1]]));
    let frames = u64::from(u32::from_be_bytes([comm[2], comm[3], comm[4], comm[5]]));
    let bits = u64::from(u16::from_be_bytes([comm[6], comm[7]]));
    let coding: [u8; 4] = if &header[8..] == b"AIFC" {
        [comm[18], comm[19], comm[20], comm[21]]
    } else {
        *b"NONE"
    };
    let width = match &coding {
        b"NONE" | b"none" | b"twos" | b"TWOS" | b"sowt" | b"SOWT" => bits.div_ceil(8),
        b"fl32" | b"FL32" => 4,
        b"fl64" | b"FL64" => 8,
        b"alaw" | b"ALAW" | b"ulaw" | b"ULAW" => 1,
        _ => return Ok(None),
    };
    let frame_bytes = channels * width;
    // Fewer SSND bytes than COMM counts is a cut file: keeping COMM's count
    // lets the decoded-frame check report it instead of accepting a prefix.
    if frame_bytes == 0 || frames.checked_mul(frame_bytes).is_none() {
        return Err(invalid());
    }
    Ok(Some(SoundExtent {
        frames,
        frame_bytes,
    }))
}

/// Ends the stream at COMM's frame count, trimming the bytes that the pinned
/// reader takes from beyond the sound data.
pub(super) struct BoundedAiff {
    pub inner: Box<dyn FormatReader>,
    pub extent: SoundExtent,
}

impl FormatReader for BoundedAiff {
    fn try_new(_: MediaSourceStream, _: &FormatOptions) -> SymResult<Self> {
        Err(SymError::Unsupported(
            "AIFF bound is installed after probing",
        ))
    }
    fn cues(&self) -> &[Cue] {
        self.inner.cues()
    }
    fn metadata(&mut self) -> Metadata<'_> {
        self.inner.metadata()
    }
    fn seek(&mut self, mode: SeekMode, to: SeekTo) -> SymResult<SeekedTo> {
        self.inner.seek(mode, to)
    }
    fn tracks(&self) -> &[Track] {
        self.inner.tracks()
    }
    fn next_packet(&mut self) -> SymResult<Packet> {
        let mut packet = self.inner.next_packet()?;
        // The reader's timestamps count frames from the true data start, so
        // the bound holds after a seek without tracking position here.
        let room = self.extent.frames.saturating_sub(packet.ts);
        if room == 0 {
            return Err(SymError::IoError(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "end of AIFF sound data",
            )));
        }
        let whole = packet.data.len() as u64 / self.extent.frame_bytes;
        if whole > room {
            let keep = usize::try_from(room * self.extent.frame_bytes)
                .map_err(|_| SymError::DecodeError("AIFF packet exceeds memory"))?;
            packet.data = packet.data.get(..keep).unwrap_or_default().into();
            packet.dur = room;
        }
        Ok(packet)
    }
    fn into_inner(self: Box<Self>) -> MediaSourceStream {
        self.inner.into_inner()
    }
}

#[cfg(test)]
#[path = "../../tests/unit/decode/aiff.rs"]
mod tests;
