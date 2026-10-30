//! Exact DSF / DFF container parsing.
//!
//! DSF (Sony) is little-endian with a fixed header layout; DFF (Philips
//! DSDIFF) is a big-endian IFF chunk tree. Both are parsed directly from the
//! first bytes of the file — this authenticates the *container* and says
//! nothing about whether its content is genuine DSD (that's [`super::spectral`]).
//!
//! DSF fields are checked against its fixed header; DFF offsets are bounded
//! by each chunk, its parent and the actual file size. A truncated or hostile
//! header must produce an error, never a panic.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::AnalysisError;

/// Base DSD64 bit rate (64 × 44.1 kHz).
pub const DSD64_RATE: u32 = 2_822_400;

/// Exact information read from a DSF/DFF header.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DsdInfo {
    /// Container: "DSF", "DFF" or "SACD".
    pub container: &'static str,
    /// 1-bit sample rate (e.g. 2 822 400 for DSD64).
    pub sample_rate: u32,
    /// Channel count declared by the header.
    pub channels: usize,
    /// Valid 1-bit samples per channel, from DSF or the uncompressed DFF extent.
    pub sample_count: Option<u64>,
    /// Exact 44.1-kHz-based power-of-two grade (64, 128, 256…), or zero for another clock.
    pub multiple: u32,
    /// `true` when the source programme uses lossless DST compression.
    pub dst_compressed: bool,
}

impl DsdInfo {
    /// Display label, e.g. "DSD64".
    pub fn label(&self) -> String {
        if self.multiple == 0 {
            format!("DSD ({} Hz)", self.sample_rate)
        } else {
            format!("DSD{}", self.multiple)
        }
    }

    /// Track length in seconds, derived from the declared sample count and
    /// rate; `0.0` when a compressed stream has no known source sample count.
    pub fn duration_secs(&self) -> f64 {
        self.sample_count
            .map(|n| n as f64 / self.sample_rate as f64)
            .unwrap_or(0.0)
    }
}

/// `N` bytes at `at`, or `None` if they aren't all there.
///
/// The callers below walk offsets derived from the file's own declared chunk
/// sizes — exactly the input that cannot be trusted to stay inside the buffer —
/// so every read has to answer `None` rather than panic. Note `checked_add`
/// and not `at + N`: such an offset can be enormous, and `at + N` would
/// overflow (a panic in debug) *before* `get` ever got to answer.
fn rd<const N: usize>(b: &[u8], at: usize) -> Option<[u8; N]> {
    b.get(at..at.checked_add(N)?)?.try_into().ok()
}

// Fixed-width integer reads, all built on `rd` so none of them can be the one
// that forgets a bounds check.

fn rd_u64_be(b: &[u8], at: usize) -> Option<u64> {
    rd(b, at).map(u64::from_be_bytes)
}

fn truncated(what: &str) -> AnalysisError {
    AnalysisError::Decode(format!("truncated {what} header"))
}

/// Parse a DSF or DFF header (first bytes of the file decide which).
pub fn parse(path: &Path) -> Result<DsdInfo, AnalysisError> {
    let mut file = std::fs::File::open(path)?;
    let magic = read_array::<4>(&mut file)?;
    file.seek(SeekFrom::Start(0))?;
    match &magic {
        b"DSD " => {
            let source = aede_audio::dsd::inspect_dsf(&mut file)
                .map_err(|error| AnalysisError::Decode(error.to_string()))?;
            validate(source.sample_rate, source.channels)?;
            Ok(DsdInfo {
                container: "DSF",
                sample_rate: source.sample_rate,
                channels: source.channels,
                sample_count: Some(source.samples),
                multiple: multiple_of(source.sample_rate),
                dst_compressed: false,
            })
        }
        b"FRM8" => {
            let size = file.metadata()?.len();
            let mut info = parse_dff_reader(&mut file, size)?;
            if info.dst_compressed
                && aede_audio::dsd::supports_pcm_profile(info.sample_rate, info.channels)
                && info.sample_rate <= 4 * DSD64_RATE
            {
                // Reuse bounded FRTE/DSTF inspection; do not guess duration from encoded bytes.
                let source = aede_audio::dsd::inspect_source(&mut file)
                    .map_err(|error| AnalysisError::Decode(error.to_string()))?;
                info.sample_count = Some(source.samples);
            }
            Ok(info)
        }
        _ => {
            let source = aede_audio::dsd::inspect_source(&mut file)
                .map_err(|error| AnalysisError::Decode(error.to_string()))?;
            Ok(DsdInfo {
                container: source.container,
                sample_rate: source.sample_rate,
                channels: source.channels,
                sample_count: Some(source.samples),
                multiple: multiple_of(source.sample_rate),
                dst_compressed: source.compressed,
            })
        }
    }
}

fn read_array<const N: usize>(reader: &mut impl Read) -> Result<[u8; N], AnalysisError> {
    let mut bytes = [0; N];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

struct DffChunk {
    id: [u8; 4],
    size: u64,
    end: u64,
    next: u64,
}

/// DSDIFF 1.5 §2.3: sizes exclude the 12-byte header and optional even pad.
/// Bounds use u64 offsets so skipping a large extension never allocates it.
fn dff_chunk(
    reader: &mut (impl Read + Seek),
    at: u64,
    limit: u64,
) -> Result<DffChunk, AnalysisError> {
    let body = at
        .checked_add(12)
        .filter(|end| *end <= limit)
        .ok_or_else(|| truncated("DFF chunk"))?;
    reader.seek(SeekFrom::Start(at))?;
    let header = read_array::<12>(reader)?;
    let id = rd(&header, 0).ok_or_else(|| truncated("DFF chunk"))?;
    let size = rd_u64_be(&header, 4).ok_or_else(|| truncated("DFF chunk"))?;
    let end = body
        .checked_add(size)
        .ok_or_else(|| truncated("DFF chunk"))?;
    let next = end
        .checked_add(size & 1)
        .filter(|end| *end <= limit)
        .ok_or_else(|| truncated("DFF chunk"))?;
    Ok(DffChunk {
        id,
        size,
        end,
        next,
    })
}

/// Walk DFF headers without a fixed scan cutoff. Unrecognized extensions are
/// skipped on disk, while known fields remain bounded by their own payloads.
fn parse_dff_reader(
    reader: &mut (impl Read + Seek),
    file_size: u64,
) -> Result<DsdInfo, AnalysisError> {
    let form_end = aede_audio::dsd::read_dff_header(reader)
        .map_err(|error| AnalysisError::Decode(error.to_string()))?;
    if form_end > file_size {
        return Err(truncated("DFF"));
    }
    let (mut info, mut audio) = (None, None);
    let mut pos = 32;
    while pos < form_end {
        let chunk = dff_chunk(reader, pos, form_end)?;
        match &chunk.id {
            b"FVER" => {
                return Err(AnalysisError::Decode(
                    "DFF: duplicate format version".into(),
                ))
            }
            b"PROP" if chunk.size >= 4 && read_array::<4>(reader)? == *b"SND " => {
                if info.is_some() {
                    return Err(AnalysisError::Decode(
                        "DFF: duplicate sound properties".into(),
                    ));
                }
                info = Some(parse_dff_properties(reader, chunk.end)?);
            }
            b"DSD " | b"DST " if info.is_none() => {
                return Err(AnalysisError::Decode(
                    "DFF: audio precedes sound properties".into(),
                ));
            }
            b"DSD " | b"DST " if audio.is_some() => {
                return Err(AnalysisError::Decode("DFF: duplicate audio".into()));
            }
            b"DSD " | b"DST " => audio = Some((chunk.id, chunk.size)),
            _ => {}
        }
        pos = chunk.next;
    }
    let mut info =
        info.ok_or_else(|| AnalysisError::Decode("DFF: missing sound properties".into()))?;
    let (kind, size) = audio.ok_or_else(|| AnalysisError::Decode("DFF: missing audio".into()))?;
    if (kind == *b"DST ") != info.dst_compressed
        || (!info.dst_compressed && (size == 0 || size % info.channels as u64 != 0))
    {
        return Err(AnalysisError::Decode("DFF: invalid audio layout".into()));
    }
    if !info.dst_compressed {
        info.sample_count = Some(
            (size / info.channels as u64)
                .checked_mul(8)
                .ok_or_else(|| AnalysisError::Decode("DFF: sample count overflow".into()))?,
        );
    }
    Ok(info)
}

fn parse_dff_properties(
    reader: &mut (impl Read + Seek),
    end: u64,
) -> Result<DsdInfo, AnalysisError> {
    let mut sample_rate = None;
    let mut channels = None;
    let mut dst = None;
    let mut pos = reader.stream_position()?;
    while pos < end {
        let chunk = dff_chunk(reader, pos, end)?;
        // DSDIFF 1.5 §§3.2.1–3.2.3: mandatory properties are unique.
        match &chunk.id {
            b"FS  " if sample_rate.is_none() && chunk.size == 4 => {
                sample_rate = Some(u32::from_be_bytes(read_array(reader)?));
            }
            b"CHNL" if channels.is_none() && chunk.size >= 2 => {
                let count = u16::from_be_bytes(read_array(reader)?);
                if chunk.size != 2 + u64::from(count) * 4 {
                    return Err(truncated("DFF channel IDs"));
                }
                channels = Some(usize::from(count));
            }
            b"CMPR" if dst.is_none() && chunk.size >= 5 => {
                let codec = read_array::<5>(reader)?;
                let name_len = codec
                    .get(4)
                    .copied()
                    .ok_or_else(|| truncated("DFF compression"))?;
                if chunk.size != 5 + u64::from(name_len) {
                    return Err(truncated("DFF compression name"));
                }
                dst = Some(match codec.get(..4) {
                    Some(b"DSD ") => false,
                    Some(b"DST ") => true,
                    _ => return Err(AnalysisError::Decode("DFF: unsupported compression".into())),
                });
            }
            b"FS  " | b"CHNL" | b"CMPR" => {
                return Err(AnalysisError::Decode(
                    "DFF: invalid or duplicate sound property".into(),
                ));
            }
            _ => {}
        }
        pos = chunk.next;
    }
    let sample_rate = sample_rate.ok_or_else(|| truncated("DFF sample rate"))?;
    let channels = channels.ok_or_else(|| truncated("DFF channels"))?;
    let dst_compressed = dst.ok_or_else(|| truncated("DFF compression"))?;
    validate(sample_rate, channels)?;
    Ok(DsdInfo {
        container: "DFF",
        sample_rate,
        channels,
        sample_count: None,
        multiple: multiple_of(sample_rate),
        dst_compressed,
    })
}

fn validate(sample_rate: u32, channels: usize) -> Result<(), AnalysisError> {
    // Accept DSD64..DSD512 at 44.1k- and 48k-based grids.
    let ok_rate = (2_000_000..=25_000_000).contains(&sample_rate);
    if !ok_rate || channels == 0 || channels > 8 {
        return Err(AnalysisError::Decode(format!(
            "implausible DSD parameters: {sample_rate} Hz, {channels} ch"
        )));
    }
    Ok(())
}

fn multiple_of(sample_rate: u32) -> u32 {
    let grade = sample_rate / 44_100;
    if sample_rate.is_multiple_of(44_100) && grade >= 64 && grade.is_power_of_two() {
        grade
    } else {
        0
    }
}

#[cfg(test)]
#[path = "../../tests/unit/dsd/container.rs"]
mod tests;
