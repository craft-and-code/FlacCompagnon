//! Preserve FLAC metadata blocks while the reference encoder replaces audio frames.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom, Write};

use super::{check_cancelled, SignError};

const LAST: u8 = 0x80;
const SEEKTABLE: u8 = 3;
const STREAMINFO_HEADER: [u8; 3] = [0, 0, 34];

pub(super) fn read_streaminfo(file: &mut File) -> Result<[u8; 42], SignError> {
    let mut header = [0; 42];
    match file.read_exact(&mut header) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => {
            return Err(SignError::NotFlac)
        }
        Err(error) => return Err(error.into()),
    }
    if &header[..4] != b"fLaC" || header[4] & !LAST != 0 || header[5..8] != STREAMINFO_HEADER {
        return Err(SignError::NotFlac);
    }
    Ok(header)
}

pub(super) fn copy_metadata(
    source: &mut File,
    staged: &mut File,
    mut streaminfo: [u8; 42],
    cancelled: &dyn Fn() -> bool,
) -> Result<(), SignError> {
    let mut source_last = streaminfo[4] & LAST != 0;
    streaminfo[4] = 0;
    staged.write_all(&streaminfo)?;
    let mut last_output = (4, 0);
    while !source_last {
        check_cancelled(cancelled)?;
        let mut header = [0; 4];
        source.read_exact(&mut header)?;
        source_last = header[0] & LAST != 0;
        let kind = header[0] & !LAST;
        let length = u64::from(u32::from_be_bytes([0, header[1], header[2], header[3]]));
        if kind == 0 || kind == 127 {
            return Err(SignError::Damaged("invalid FLAC metadata block".into()));
        }
        let mut body = (&mut *source).take(length);
        // The old table indexes byte offsets into the old compressed frames.
        // Keep sample-based metadata, including cuesheets, and copy other blocks intact.
        let copied = if kind == SEEKTABLE {
            io::copy(&mut body, &mut io::sink())?
        } else {
            last_output = (staged.stream_position()?, kind);
            header[0] = kind;
            staged.write_all(&header)?;
            io::copy(&mut body, staged)?
        };
        if copied != length {
            return Err(SignError::Damaged("truncated FLAC metadata block".into()));
        }
    }
    let end = staged.stream_position()?;
    staged.seek(SeekFrom::Start(last_output.0))?;
    staged.write_all(&[last_output.1 | LAST])?;
    staged.seek(SeekFrom::Start(end))?;
    Ok(())
}
