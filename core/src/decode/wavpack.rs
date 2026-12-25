//! Storage alignment for integer WavPack. Aède exposes the valid depth but
//! normalizes the unpacked storage word, which can include low padding bits.
use crate::AnalysisError;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// Check the representation across audio blocks before using integer evidence.
/// See WavPack's public wavpack.h (WavpackHeader, BYTES_STORED, SHIFT_MASK,
/// HYBRID_FLAG) and the WavPack 5 Library Documentation, p. 10.
pub(super) fn normalization(
    path: &Path,
    bits: u32,
    cancelled: &dyn Fn() -> bool,
) -> Result<f64, AnalysisError> {
    let mut file = File::open(path)?;
    let length = file.metadata()?.len();
    let mut offset = 0u64;
    let mut padding = None;
    let invalid = || AnalysisError::Decode("inconsistent WavPack integer storage".into());
    while offset < length {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        file.seek(SeekFrom::Start(offset))?;
        let mut header = [0; 32];
        file.read_exact(&mut header)?;
        if header.starts_with(b"APETAGEX") || header.starts_with(b"TAG") {
            break;
        }
        if !header.starts_with(b"wvpk") {
            return Err(invalid());
        }
        let word = |at| {
            header
                .get(at..at + 4)
                .and_then(|bytes| bytes.try_into().ok())
                .map(u32::from_le_bytes)
                .ok_or_else(invalid)
        };
        let size = u64::from(word(4)?) + 8;
        if size < 32 || size > length - offset {
            return Err(invalid());
        }
        offset += size;
        if word(20)? == 0 {
            continue;
        }
        let flags = word(24)?;
        let width = ((flags & 3) + 1) * 8;
        let shift = (flags >> 13) & 31;
        // The decoder reports losslessness at open. A later hybrid block
        // or a changed storage width must never certify a partial track.
        if flags & (0x08 | 0x80) != 0
            || width != bits + shift
            || padding
                .replace(shift)
                .is_some_and(|previous| previous != shift)
        {
            return Err(invalid());
        }
    }
    Ok(2.0_f64.powi(-(padding.ok_or_else(invalid)? as i32)))
}
