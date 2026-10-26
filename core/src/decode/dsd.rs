//! Legacy optional DSD decoding outside the initial native rate/channel profile.
//!
//! The shared native reader handles the initial rate/channel profile. Other
//! admitted uncompressed DSD profiles may use the optional FFmpeg executable.
//! Spectral calculation and PNG rendering remain native Rust. No shell is
//! involved: arguments go through `Command::arg`, never a command line.

use std::io::Read;
use std::path::Path;
use std::process::{Child, Stdio};

use super::probe::validate_pcm_samples;
use super::{local_ffmpeg_command, DecodeOutcome};
use crate::analysis::analyzer::StreamAnalyzer;
use crate::AnalysisError;

/// Read size for ffmpeg's stdout. Large enough that the pipe is rarely the
/// bottleneck, small enough to stay a rounding error against the decoded
/// audio itself.
const PIPE_CHUNK: usize = 1 << 16;

/// Decode native DSD64/128 mono/stereo, or use the legacy external path for other profiles.
/// Stream the PCM into the
/// analyzer.
///
/// Both paths convert DSD to float PCM at `dsd_rate / 8` (352.8 kHz for DSD64);
/// `decoded_rate` is that *decoded* rate, and it is what the spectral analysis
/// must use — not the 1-bit rate from the container header.
pub fn decode_and_analyze_dsd(
    ffmpeg: &str,
    path: &Path,
    channels: usize,
    decoded_rate: u32,
) -> Result<DecodeOutcome, AnalysisError> {
    validate_parameters(channels, decoded_rate)?;
    let source = validate_source_properties(path, channels, decoded_rate)?;
    if aede_audio::dsd::supports_pcm_profile(source.sample_rate, source.channels) {
        return super::dsd_native::decode_and_analyze_dsd_selected(
            path,
            channels,
            decoded_rate,
            crate::AnalysisSelection::all(),
            &|| false,
        );
    }
    decode_and_analyze_dsd_selected(
        ffmpeg,
        path,
        channels,
        decoded_rate,
        crate::AnalysisSelection::all(),
        &|| false,
    )
}

pub(crate) fn decode_and_analyze_dsd_selected(
    ffmpeg: &str,
    path: &Path,
    channels: usize,
    decoded_rate: u32,
    selection: crate::AnalysisSelection,
    cancelled: &dyn Fn() -> bool,
) -> Result<DecodeOutcome, AnalysisError> {
    validate_parameters(channels, decoded_rate)?;
    let mut analyzer = StreamAnalyzer::new_selected(channels, decoded_rate, selection);
    let frame_count = visit_dsd_pcm(
        ffmpeg,
        path,
        channels,
        decoded_rate,
        &mut |frame| {
            analyzer.push_frame(frame, None);
            Ok(())
        },
        cancelled,
    )?;

    Ok(DecodeOutcome {
        format: "DSD".to_string(),
        codec: None, // container already says everything this field would
        sample_rate: decoded_rate,
        channels,
        declared_bits: None, // 1-bit stream; PCM bit depth does not apply
        duration_secs: frame_count as f64 / decoded_rate.max(1) as f64,
        analyzer,
    })
}

/// Stream finite decoded DSD PCM frames through the existing optional FFmpeg decoder.
/// Dropping or cancelling the visitor kills and reaps the child process.
pub fn visit_dsd_pcm(
    ffmpeg: &str,
    path: &Path,
    channels: usize,
    decoded_rate: u32,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<u64, AnalysisError> {
    validate_parameters(channels, decoded_rate)?;
    admit(cancelled)?;

    // A literal relative name such as "file:track.dsf" must not become an
    // FFmpeg URL selecting a different source from the one we inspected.
    let path = std::fs::canonicalize(path)?;
    let source = validate_source_properties(&path, channels, decoded_rate)?;
    admit(cancelled)?;
    let mut child = DecodeProcess(
        local_ffmpeg_command(ffmpeg)
            .arg("-v")
            .arg("error")
            .arg("-i")
            .arg(&path)
            .args([
                "-f",
                "wav",
                "-rf64",
                "never",
                "-acodec",
                "pcm_f32le",
                "-map_metadata",
                "-1",
                "pipe:1",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .stdin(Stdio::null())
            .spawn()
            .map_err(|e| AnalysisError::Decode(format!("ffmpeg spawn failed: {e}")))?,
    );

    let mut stdout = child
        .0
        .stdout
        .take()
        .ok_or_else(|| AnalysisError::Decode("ffmpeg produced no output pipe".into()))?;

    let frame_count = visit_pcm_output(
        &mut stdout,
        channels,
        decoded_rate,
        source.sample_count.map(|bits| bits.div_ceil(8)),
        sink,
        cancelled,
    )?;

    admit(cancelled)?;
    let status = child
        .0
        .wait()
        .map_err(|e| AnalysisError::Decode(format!("ffmpeg wait failed: {e}")))?;
    admit(cancelled)?;
    if !status.success() || frame_count == 0 {
        return Err(AnalysisError::Decode(
            "ffmpeg could not decode this DSD file".into(),
        ));
    }

    Ok(frame_count)
}

// Dropping std::process::Child does not stop or reap it. Read/validation errors
// must not leave FFmpeg running against a closed pipe or retain a zombie.
struct DecodeProcess(Child);

impl Drop for DecodeProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

// Validate the format actually emitted by the external decoder before any
// sample reaches a sink. A file can change after its input header was checked.
fn visit_pcm_output(
    stdout: &mut impl Read,
    channels: usize,
    decoded_rate: u32,
    expected_frames: Option<u64>,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<u64, AnalysisError> {
    admit(cancelled)?;
    let (actual_rate, actual_channels) = aede_audio::pcm_wave::read_format(stdout)
        .map_err(|error| AnalysisError::Decode(error.to_string()))?;
    admit(cancelled)?;
    if actual_rate != decoded_rate || usize::from(actual_channels) != channels {
        return Err(AnalysisError::Decode(
            "DSD decoder format changed before PCM publication".into(),
        ));
    }
    visit_pcm_frames(stdout, channels, expected_frames, sink, cancelled)
}

fn visit_pcm_frames(
    stdout: &mut impl Read,
    channels: usize,
    expected_frames: Option<u64>,
    sink: &mut dyn FnMut(&[f32]) -> Result<(), AnalysisError>,
    cancelled: &dyn Fn() -> bool,
) -> Result<u64, AnalysisError> {
    let mut carry: Vec<u8> = Vec::new();
    let mut buf = vec![0u8; PIPE_CHUNK];
    let mut frame = vec![0f32; channels];
    let frame_bytes = channels * 4;
    let mut frame_count: u64 = 0;

    loop {
        admit(cancelled)?;
        let n = stdout
            .read(&mut buf)
            .map_err(|e| AnalysisError::Decode(format!("ffmpeg read failed: {e}")))?;
        admit(cancelled)?;
        if n == 0 {
            break;
        }
        carry.extend_from_slice(&buf[..n]);
        // Only whole frames can be pushed; a partial one at the end of this
        // read stays in `carry` and is completed by the next one.
        let whole = carry.len() / frame_bytes * frame_bytes;
        for chunk in carry[..whole].chunks_exact(frame_bytes) {
            if expected_frames.is_some_and(|expected| frame_count >= expected) {
                return Err(AnalysisError::Decode(
                    "FFmpeg exceeded the DSD sample count".into(),
                ));
            }
            for (c, s) in frame.iter_mut().enumerate() {
                let o = c * 4;
                *s = f32::from_le_bytes([chunk[o], chunk[o + 1], chunk[o + 2], chunk[o + 3]]);
            }
            validate_pcm_samples(&frame)?;
            admit(cancelled)?;
            sink(&frame)?;
            frame_count += 1;
        }
        carry.drain(..whole);
    }

    // EOF may unblock a read after ownership/cancellation changed. Finishing
    // the byte stream alone does not admit a successful result publication.
    admit(cancelled)?;
    if !carry.is_empty() {
        return Err(AnalysisError::Decode("incomplete FFmpeg PCM frame".into()));
    }
    if expected_frames.is_some_and(|expected| frame_count != expected) {
        return Err(AnalysisError::Decode(
            "FFmpeg returned incomplete DSD audio".into(),
        ));
    }
    Ok(frame_count)
}

fn admit(cancelled: &dyn Fn() -> bool) -> Result<(), AnalysisError> {
    if cancelled() {
        Err(AnalysisError::Decode("cancelled".into()))
    } else {
        Ok(())
    }
}

// The external decoder must not turn stale caller hints into a different
// channel stride or time axis, nor relabel ordinary PCM as DSD.
fn validate_source_properties(
    path: &Path,
    channels: usize,
    decoded_rate: u32,
) -> Result<crate::dsd::DsdInfo, AnalysisError> {
    if !std::fs::metadata(path)?.is_file() {
        return Err(AnalysisError::Decode(
            "DSD source is not a regular file".into(),
        ));
    }
    let source = crate::dsd::parse(path)?;
    if source.channels != channels || source.sample_rate / 8 != decoded_rate {
        return Err(AnalysisError::Decode(
            "DSD properties changed before decoding".into(),
        ));
    }
    Ok(source)
}

fn validate_parameters(channels: usize, decoded_rate: u32) -> Result<(), AnalysisError> {
    if !(1..=8).contains(&channels) || decoded_rate == 0 {
        return Err(AnalysisError::Decode(
            "DSD: invalid stream parameters".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
#[path = "../../tests/unit/decode/dsd.rs"]
mod tests;
