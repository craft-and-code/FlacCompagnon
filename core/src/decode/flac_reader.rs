//! One FLAC block visitor for filesystem and browser input. Validate the
//! original samples before reporting any successful measurements.
use super::{validate_decoded_frames, DecodeOutcome, FlacMd5Status};
use crate::analysis::analyzer::StreamAnalyzer;
use crate::AnalysisError;
use md5::{Digest, Md5};
use std::io::Read;

pub(super) fn validate_reader<R: Read>(
    reader: claxon::FlacReader<R>,
) -> Result<claxon::FlacReader<R>, AnalysisError> {
    let info = reader.streaminfo();
    if info.sample_rate == 0
        || info.channels == 0
        || info.bits_per_sample == 0
        || info.bits_per_sample > 32
    {
        return Err(AnalysisError::Decode("invalid FLAC stream info".into()));
    }
    Ok(reader)
}

pub(super) struct FlacDecoded {
    pub(super) sample_rate: u32,
    pub(super) channels: usize,
    pub(super) bits: u32,
    pub(super) duration_secs: f64,
    pub(super) frame_count: u64,
    pub(super) analyzer: Option<StreamAnalyzer>,
    pub(super) md5: FlacMd5Status,
}

impl FlacDecoded {
    pub(super) fn outcome(self) -> Result<(DecodeOutcome, FlacMd5Status), AnalysisError> {
        let analyzer = self.analyzer.ok_or_else(|| {
            AnalysisError::Decode("FLAC analysis did not produce measurements".into())
        })?;
        Ok((
            DecodeOutcome {
                format: "FLAC".to_string(),
                codec: None,
                sample_rate: self.sample_rate,
                channels: self.channels,
                declared_bits: Some(self.bits),
                duration_secs: self.duration_secs,
                analyzer,
            },
            self.md5,
        ))
    }
}

pub(super) type IntegerSink<'a> =
    dyn FnMut(&[i32], &super::BasicInfo) -> Result<(), AnalysisError> + 'a;

#[cfg(target_arch = "wasm32")]
pub(crate) fn analyze_reader(
    source: impl Read,
    selection: crate::AnalysisSelection,
    pcm: &mut Vec<f32>,
) -> Result<(DecodeOutcome, FlacMd5Status), AnalysisError> {
    let reader = validate_reader(
        claxon::FlacReader::new(source)
            .map_err(|e| AnalysisError::Decode(format!("flac open failed: {e}")))?,
    )?;
    let info = reader.streaminfo();
    if info.channels > 2
        || !(8_000..=192_000).contains(&info.sample_rate)
        || info.bits_per_sample > 24
    {
        return Err(AnalysisError::Unsupported(
            "Expected mono or stereo FLAC, 8–192 kHz, up to 24 bits".into(),
        ));
    }
    let decoded = |result: FlacDecoded| {
        if info
            .samples
            .is_some_and(|expected| expected != result.frame_count)
        {
            return Err(AnalysisError::Decode(
                "FLAC frame count differs from STREAMINFO".into(),
            ));
        }
        result.outcome()
    };
    let retain = selection.enabled(crate::AnalysisKind::Authenticity)
        && crate::transcode::supported_rate_khz(info.sample_rate).is_some();
    if !retain {
        return decoded(read_blocks(reader, true, Some(selection), None, &|| false)?);
    }

    // Keep the experiment's duration limit. Interleaved stereo now
    // needs at most 128 MiB at the original 2^24 frame cap.
    const MAX_FRAMES: usize = 1 << 24;
    let too_large = || {
        AnalysisError::Unsupported("Track exceeds the prototype's codec search memory limit".into())
    };
    let frames = info
        .samples
        .and_then(|n| usize::try_from(n).ok())
        .filter(|&n| n <= MAX_FRAMES)
        .ok_or_else(too_large)?;
    let samples = frames
        .checked_mul(info.channels as usize)
        .ok_or_else(too_large)?;
    pcm.try_reserve_exact(samples).map_err(|_| too_large())?;
    let scale = scale_factor(info.bits_per_sample);
    let mut collect = |packet: &[i32], _: &super::BasicInfo| {
        if packet.len() > samples.saturating_sub(pcm.len()) {
            return Err(AnalysisError::Decode(
                "FLAC frame count exceeds STREAMINFO".into(),
            ));
        }
        pcm.extend(packet.iter().map(|&sample| sample as f32 * scale));
        Ok(())
    };
    decoded(read_blocks(
        reader,
        true,
        Some(selection),
        Some(&mut collect),
        &|| false,
    )?)
}

fn scale_factor(bits: u32) -> f32 {
    1.0f32 / (1u64 << (bits - 1)) as f32
}

pub(super) fn read_blocks(
    mut reader: claxon::FlacReader<impl Read>,
    verify_md5: bool,
    selection: Option<crate::AnalysisSelection>,
    mut sink: Option<&mut IntegerSink<'_>>,
    cancelled: &dyn Fn() -> bool,
) -> Result<FlacDecoded, AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    let info = reader.streaminfo();
    let sample_rate = info.sample_rate;
    let channels = info.channels as usize;
    let bits = info.bits_per_sample;
    let total_frames_hint = info.samples;
    let stored = info.md5sum;
    let has_signature = stored != [0u8; 16];

    let scale = scale_factor(bits);
    let bytes_per_sample = bits.div_ceil(8) as usize;
    let mut hasher = (has_signature && verify_md5).then(Md5::new);

    let mut analyzer =
        selection.map(|selection| StreamAnalyzer::new_selected(channels, sample_rate, selection));
    let mut frame_f32 = vec![0.0f32; channels];
    let mut frame_i32 = vec![0i32; channels];
    let mut byte_row: Vec<u8> = Vec::new();
    let mut frame_count: u64 = 0;
    let mut native_packet = Vec::new();
    let basic = super::BasicInfo {
        sample_rate,
        channels,
        bits: Some(bits),
        format: "FLAC".into(),
    };

    let mut blocks = reader.blocks();
    let mut buffer: Vec<i32> = Vec::new();
    loop {
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        native_packet.clear();
        let block = match blocks.read_next_or_eof(buffer) {
            Ok(Some(b)) => b,
            Ok(None) => break,
            Err(claxon::Error::Unsupported(feature)) => {
                return Err(AnalysisError::Unsupported(format!("FLAC: {feature}")));
            }
            // claxon predates the 32-bit frame-header code (RFC 9639 §9.1.4).
            // Route this profile through the shared verifier, which still
            // requires complete frames, valid CRCs and the original MD5.
            Err(claxon::Error::FormatError(_)) if bits == 32 => {
                return Err(AnalysisError::Unsupported("FLAC: 32-bit frames".into()));
            }
            Err(e) => return Err(AnalysisError::Decode(format!("flac decode error: {e}"))),
        };
        validate_block_channels(&block, channels)?;
        let n = block.duration() as usize;
        if hasher.is_some() {
            byte_row.clear();
            byte_row.reserve(n * channels * bytes_per_sample);
        }
        for t in 0..n {
            for c in 0..channels {
                let s = block_sample(&block, c, t)?;
                if sink.is_some() {
                    native_packet.push(s);
                }
                if selection.is_some() {
                    frame_i32[c] = s;
                    frame_f32[c] = s as f32 * scale;
                }
                if hasher.is_some() {
                    let le = (s as u32).to_le_bytes();
                    byte_row.extend_from_slice(&le[..bytes_per_sample]);
                }
            }
            if let Some(analyzer) = &mut analyzer {
                analyzer.push_frame(&frame_f32, Some(&frame_i32));
            }
            frame_count += 1;
        }
        if let Some(sink) = &mut sink {
            sink(&native_packet, &basic)?;
        }
        if let Some(h) = &mut hasher {
            h.update(&byte_row);
        }
        buffer = block.into_buffer();
    }
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    validate_decoded_frames(frame_count, total_frames_hint)?;

    let md5_status = if !has_signature {
        FlacMd5Status::NoSignature
    } else if let Some(h) = hasher {
        // `finalize` consumes the hasher, so this cannot be a match guard.
        if h.finalize().as_slice() == stored.as_slice() {
            FlacMd5Status::Match
        } else {
            FlacMd5Status::Mismatch
        }
    } else {
        // A signature is present but verification was not asked for.
        FlacMd5Status::Present
    };

    let duration_secs = total_frames_hint
        .map(|n| n as f64 / sample_rate as f64)
        .unwrap_or(frame_count as f64 / sample_rate as f64);

    Ok(FlacDecoded {
        frame_count,
        sample_rate,
        channels,
        bits,
        duration_secs,
        analyzer,
        md5: md5_status,
    })
}

pub(super) fn validate_block_channels(
    block: &claxon::frame::Block,
    channels: usize,
) -> Result<(), AnalysisError> {
    if block.channels() as usize != channels {
        return Err(AnalysisError::Decode(
            "FLAC channel count changed during decoding".into(),
        ));
    }
    Ok(())
}

pub(super) fn block_sample(
    block: &claxon::frame::Block,
    channel: usize,
    frame: usize,
) -> Result<i32, AnalysisError> {
    // `channel()` can panic, so validate against this block, not STREAMINFO.
    if channel >= block.channels() as usize {
        return Err(AnalysisError::Decode("invalid FLAC channel index".into()));
    }
    block
        .channel(channel as u32)
        .get(frame)
        .copied()
        .ok_or_else(|| AnalysisError::Decode("incomplete FLAC block".into()))
}
