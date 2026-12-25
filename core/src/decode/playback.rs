//! Decoding for the preview player rather than for analysis: no analyzer, no
//! integer reconstruction, just interleaved `f32` out.
//!
//! The progressive reader delegates to aede-audio. The whole-file helper remains
//! for explicit conversion/analysis workflows; preview playback never uses it.
//!
//! DSD measurement input uses the shared wideband profile; the minimal device
//! player independently selects its ultrasonic-filtered listening profile.

use std::path::Path;

use crate::AnalysisError;

/// Fully-decoded PCM audio: interleaved `f32` samples in `[-1.0, 1.0]`, at the
/// file's own sample rate and channel count.
pub struct PcmAudio {
    /// Interleaved `f32` samples, `[-1.0, 1.0]`.
    pub samples: Vec<f32>,
    /// Sample rate the file was decoded at, in Hz.
    pub sample_rate: u32,
    /// Channel count the samples are interleaved across.
    pub channels: usize,
}

/// Decode `path` into an in-memory interleaved PCM buffer.
///
/// Built on [`PcmStreamDecoder`] rather than repeating the decode loop: that
/// costs one `Vec` per packet over a hand-rolled version, which is invisible
/// next to decoding the file at all, and it means a fix to the packet loop
/// cannot land in one of the two paths and miss the other.
///
/// FLAC is the exception, and takes claxon first — see
/// [`super::decode_flac_to_pcm`] for why. Symphonia still runs if claxon
/// declines, so neither library being unhappy with a particular file is on
/// its own fatal.
pub fn decode_to_pcm(path: &Path) -> Result<PcmAudio, AnalysisError> {
    decode_to_pcm_cancellable(path, &|| false)
}

pub(crate) fn decode_to_pcm_cancellable(
    path: &Path,
    cancelled: &dyn Fn() -> bool,
) -> Result<PcmAudio, AnalysisError> {
    if cancelled() {
        return Err(AnalysisError::Decode("cancelled".into()));
    }
    // The lattice sweep needs the same amplitude as the signal pass, including
    // WavPack with fewer valid bits than the original storage word.
    if super::detect_container(path) == Some("WavPack") {
        let mut samples = Vec::new();
        let (info, _) = super::visit_pcm(
            path,
            &mut |block| {
                samples.extend_from_slice(block);
                Ok(())
            },
            cancelled,
        )?;
        return Ok(PcmAudio {
            samples,
            sample_rate: info.sample_rate,
            channels: info.channels,
        });
    }
    let is_flac = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("flac"));
    if is_flac {
        match super::flac::decode_flac_to_pcm_cancellable(path, cancelled) {
            Ok(pcm) => return Ok(pcm),
            Err(error) if cancelled() => return Err(error),
            Err(_) => {}
        }
    }
    let mut decoder = PcmStreamDecoder::open(path)?;
    let sample_rate = decoder.sample_rate;
    let channels = decoder.channels;

    let mut samples: Vec<f32> = Vec::new();
    while let Some(chunk) = decoder.next_chunk_cancellable(cancelled)? {
        samples.extend_from_slice(&chunk);
    }

    if samples.is_empty() {
        return Err(AnalysisError::Decode("no audio data decoded".into()));
    }

    Ok(PcmAudio {
        samples,
        sample_rate,
        channels,
    })
}

/// Compatibility adapter over the shared catalogue-independent progressive reader.
/// Analysis decoding retains its separate original-precision paths.
pub struct PcmStreamDecoder {
    inner: aede_audio::decode::PcmStreamDecoder,
    /// Source frames per second.
    pub sample_rate: u32,
    /// Interleaved channels per frame.
    pub channels: usize,
}
impl PcmStreamDecoder {
    /// Probe a local audio file without decoding the whole track.
    pub fn open(path: &Path) -> Result<Self, AnalysisError> {
        let inner = aede_audio::decode::PcmStreamDecoder::open(path)
            .map_err(|e| AnalysisError::Decode(e.to_string()))?;
        Ok(Self {
            sample_rate: inner.sample_rate,
            channels: inner.channels,
            inner,
        })
    }
    /// Yield finite complete PCM packets using the shared decoder.
    pub fn next_chunk(&mut self) -> Result<Option<Vec<f32>>, AnalysisError> {
        self.next_chunk_cancellable(&|| false)
    }

    fn next_chunk_cancellable(
        &mut self,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Option<Vec<f32>>, AnalysisError> {
        self.inner
            .next_chunk_admitted(|| {
                if cancelled() {
                    Err(aede_audio::decode::DecodeError("cancelled".into()))
                } else {
                    Ok(())
                }
            })
            .map_err(|e| AnalysisError::Decode(e.to_string()))
    }
}
