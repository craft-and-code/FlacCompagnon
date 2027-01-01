//! Single-file FLAC analysis over a seekable browser input.
use super::{measurements, record, stage, transcode};
use crate::{decode, AnalysisError, AnalysisSelection, FileAnalysis};
use md5::{Digest, Md5};
use std::io::{self, Read, Seek};
use std::path::Path;

struct Input<R> {
    reader: R,
    md5: Md5,
    crc: crc32fast::Hasher,
    bytes: u64,
}

impl<R: Read> Read for Input<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.reader.read(buf)?;
        let chunk = buf
            .get(..n)
            .ok_or_else(|| io::Error::other("Invalid read size"))?;
        self.md5.update(chunk);
        self.crc.update(chunk);
        self.bytes += n as u64;
        Ok(n)
    }
}

/// Analyze one native FLAC from a browser File. Only the codec search
/// retains a full track. File fingerprints ride on the streaming decode.
pub fn analyze_flac(
    mut reader: impl Read + Seek,
    name: &str,
    size: u64,
    selection: AnalysisSelection,
) -> Result<FileAnalysis, AnalysisError> {
    stage::enter(stage::Stage::Probing);
    let metadata = decode::metadata_bytes(&mut reader, size)
        .ok_or_else(|| AnalysisError::Decode("Invalid FLAC metadata".into()))?;
    reader.rewind()?;
    let mut source = Input {
        reader,
        md5: Md5::new(),
        crc: crc32fast::Hasher::new(),
        bytes: 0,
    };
    stage::enter(stage::Stage::Decoding);
    let decoded = decode::analyze_reader(&mut source, selection)?;
    let outcome = decoded.outcome;
    if source.bytes != size {
        return Err(AnalysisError::Decode("Incomplete FLAC file".into()));
    }
    let mut result = record::empty(Path::new(name), size);
    result.file_md5 = Some(format!("{:x}", source.md5.finalize()));
    result.file_crc32 = Some(format!("{:08x}", source.crc.finalize()));
    result.flac_md5 = Some(decoded.md5);
    let packets = decode::packet_stats(size - metadata, &outcome);
    if packets.frames == 0 {
        return Err(AnalysisError::Decode("No FLAC audio frames".into()));
    }
    let rate = outcome.sample_rate;
    let bits = outcome.declared_bits;
    let search = decoded.pcm.map(|pcm| {
        move || {
            transcode::detect_channels(
                Some(crate::transcode::Source::Flac(&pcm)),
                rate,
                bits,
                &Default::default(),
                &Default::default(),
                &|| false,
            )
        }
    });
    measurements::finish_with_search(outcome, packets, &mut result, selection, &|| false, search);
    result.bitrate_kbps = result
        .bitrate_kbps
        .or_else(|| record::bitrate_kbps(size, result.duration_secs));
    result.restrict_to(selection);
    Ok(result)
}
