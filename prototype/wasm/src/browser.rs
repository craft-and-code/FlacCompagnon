//! Browser plumbing for the FLAC benchmark. The worker supplies bounded file slices.

use flaccompagnon_core::{pipeline::analyze_flac, with_stage_hook};
use std::io::{self, BufReader, Read, Seek, SeekFrom};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(catch, js_name = readSlice)]
    fn read_slice(start: u32, length: u32) -> Result<js_sys::Uint8Array, JsValue>;
    #[wasm_bindgen(js_name = onStage)]
    fn on_stage(name: &str);
}

struct LocalFile {
    pos: u32,
    len: u32,
}

impl Read for LocalFile {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let count = buffer.len().min((self.len - self.pos) as usize);
        if count == 0 {
            return Ok(0);
        }
        let data = read_slice(self.pos, count as u32)
            .map_err(|_| io::Error::other("Could not read the selected file"))?;
        if data.length() as usize != count {
            return Err(io::Error::from(io::ErrorKind::UnexpectedEof));
        }
        data.copy_to(&mut buffer[..count]);
        self.pos += data.length();
        Ok(count)
    }
}

impl Seek for LocalFile {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let position = match to {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::End(n) => u64::from(self.len).checked_add_signed(n),
            SeekFrom::Current(n) => u64::from(self.pos).checked_add_signed(n),
        };
        let pos = position
            .filter(|&n| n <= u64::from(self.len))
            .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        self.pos = pos as u32;
        Ok(pos)
    }
}

/// Return a one-track snapshot with the same precision as a CLI export.
#[wasm_bindgen]
pub fn analyze(name: &str, len: u32, full: bool) -> Result<String, String> {
    let checks = crate::checks(full)?;
    let input = BufReader::with_capacity(256 * 1024, LocalFile { pos: 0, len });
    let result = with_stage_hook(
        |stage| on_stage(stage.id()),
        || analyze_flac(input, name, len.into(), checks),
    )
    .map_err(|e| e.to_string())?;
    crate::snapshot(result)
}
