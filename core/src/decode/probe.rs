//! Shared container probe and the strict analysis packet visitor.

use std::fs::File;
use std::path::Path;

use symphonia::core::audio::{AudioBufferRef, SampleBuffer, SignalSpec};
use symphonia::core::codecs::{CodecParameters, Decoder, DecoderOptions};
use symphonia::core::conv::ConvertibleSample;
use symphonia::core::formats::{FormatOptions, FormatReader};
#[cfg(test)]
use symphonia::core::io::MediaSourceStream;
use symphonia::core::probe::Hint;
use symphonia::core::sample::Sample;

use super::container::{codec_label, format_label, missing_decoder_reason};
use crate::AnalysisError;

/// A probed file: its reader, positioned before the first packet, and the
/// codec parameters of the track worth decoding.
pub(super) struct ProbedTrack {
    pub format: Box<dyn FormatReader>,
    pub track_id: u32,
    pub params: CodecParameters,
}

/// Totals for the selected audio track, excluding container metadata.
#[derive(Debug, Default)]
pub(crate) struct PacketStats {
    pub frames: u64,
    pub audio_bytes: u64,
    pub untrimmed_frames: u64,
}

/// Probe `path` and locate its default track.
///
/// `gapless` mirrors Symphonia's `enable_gapless`: it trims the encoder delay
/// and padding declared by formats that record them (MP3/AAC). Analysis and
/// playback want it on, so what we measure and what a player would output are
/// the same samples. [`probe_info`] leaves it off because it never reads a
/// packet, so the setting cannot affect its answer either way.
pub(super) fn probe(path: &Path, gapless: bool) -> Result<ProbedTrack, AnalysisError> {
    let file = File::open(path)?;
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let shared = aede_audio::decode::probe_file(
        file,
        &hint,
        &FormatOptions {
            enable_gapless: gapless,
            ..Default::default()
        },
    )
    .map_err(|e| AnalysisError::Decode(e.to_string()))?;
    let (mut format, track_id, mut params) = (shared.format, shared.track_id, shared.params);
    if let Some(extent) = super::aiff::sound_extent(path)? {
        params.n_frames = Some(extent.frames);
        format = Box::new(super::aiff::BoundedAiff {
            inner: format,
            extent,
        });
    }

    Ok(ProbedTrack {
        format,
        track_id,
        params,
    })
}

impl ProbedTrack {
    // The strict analysis and spectrogram paths share packet selection, reset
    // handling and format validation; playback has its own recovery policy.
    pub(super) fn visit_decoded(
        &mut self,
        cancelled: &dyn Fn() -> bool,
        sink: &mut dyn FnMut(AudioBufferRef<'_>) -> Result<(), AnalysisError>,
    ) -> Result<PacketStats, AnalysisError> {
        use symphonia::core::errors::Error as SymError;
        let sample_rate = self.sample_rate()?;
        let channels = self.channels()?;
        let expected_alac_frames = if self.params.codec == symphonia::core::codecs::CODEC_TYPE_ALAC
        {
            aede_audio::decode::declared_pcm_frames(&self.params)
                .map_err(|e| AnalysisError::Decode(e.to_string()))?
        } else {
            None
        };
        let mut decoder = self.make_decoder()?;
        let mut frames = 0_u64;
        let mut audio_bytes = 0_u64;
        let mut untrimmed_frames = 0_u64;
        loop {
            if cancelled() {
                return Err(AnalysisError::Decode("cancelled".into()));
            }
            let packet = match self.format.next_packet() {
                Ok(packet) => packet,
                Err(SymError::IoError(error))
                    if error.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    break
                }
                Err(SymError::ResetRequired) => {
                    return Err(AnalysisError::Decode(
                        "stream changed during analysis".into(),
                    ))
                }
                Err(error) => return Err(AnalysisError::Decode(format!("packet error: {error}"))),
            };
            // A regular-file read or codec call can finish after owner retirement.
            if cancelled() {
                return Err(AnalysisError::Decode("cancelled".into()));
            }
            if packet.track_id() != self.track_id {
                continue;
            }
            let decoded = decoder
                .decode(&packet)
                .map_err(|e| AnalysisError::Decode(format!("decode error: {e}")))?;
            validate_decoded_spec(&decoded, sample_rate, channels)?;
            if cancelled() {
                return Err(AnalysisError::Decode("cancelled".into()));
            }
            frames = frames
                .checked_add(decoded.frames() as u64)
                .ok_or_else(|| AnalysisError::Decode("audio frame count overflow".into()))?;
            if expected_alac_frames.is_some_and(|expected| frames > expected) {
                return Err(AnalysisError::Decode(
                    "ALAC exceeds declared PCM frame count".into(),
                ));
            }
            audio_bytes = audio_bytes
                .checked_add(packet.buf().len() as u64)
                .ok_or_else(|| AnalysisError::Decode("encoded audio byte count overflow".into()))?;
            // The packet bytes include encoder delay and padding. Use the
            // same clock when estimating their bitrate.
            untrimmed_frames = untrimmed_frames
                .checked_add(
                    decoded.frames() as u64
                        + u64::from(packet.trim_start())
                        + u64::from(packet.trim_end()),
                )
                .ok_or_else(|| AnalysisError::Decode("encoded audio duration overflow".into()))?;
            sink(decoded)?;
        }
        if cancelled() {
            return Err(AnalysisError::Decode("cancelled".into()));
        }
        if expected_alac_frames.is_some_and(|expected| frames != expected) {
            return Err(AnalysisError::Decode("incomplete ALAC stream".into()));
        }
        if matches!(
            self.params.codec,
            symphonia::core::codecs::CODEC_TYPE_ALAC | symphonia::core::codecs::CODEC_TYPE_AAC
        ) && decoder.finalize().verify_ok == Some(false)
        {
            return Err(AnalysisError::Decode(
                "incomplete native audio stream".into(),
            ));
        }
        if self.params.codec == symphonia::core::codecs::CODEC_TYPE_OPUS
            && decoder.finalize().verify_ok != Some(true)
        {
            return Err(AnalysisError::Decode("incomplete Opus stream".into()));
        }
        Ok(PacketStats {
            frames,
            audio_bytes,
            untrimmed_frames,
        })
    }

    pub(super) fn sample_rate(&self) -> Result<u32, AnalysisError> {
        self.params
            .sample_rate
            .filter(|rate| *rate != 0)
            .ok_or_else(|| AnalysisError::Decode("missing sample rate".into()))
    }

    pub(super) fn channels(&self) -> Result<usize, AnalysisError> {
        self.params
            .channels
            .map(|c| c.count())
            .filter(|channels| *channels != 0)
            .ok_or_else(|| AnalysisError::Decode("missing channel layout".into()))
    }

    pub(super) fn make_decoder(&self) -> Result<Box<dyn Decoder>, AnalysisError> {
        aede_audio::decode::make_decoder(&self.params, &DecoderOptions::default()).map_err(|e| {
            // A codec Symphonia can name but not decode gets said plainly
            // — see `missing_decoder_reason`. Everything else keeps
            // Symphonia's own wording, which is the honest answer when we
            // don't know better.
            AnalysisError::Decode(match missing_decoder_reason(self.params.codec) {
                Some(reason) => reason.to_string(),
                None => format!("no decoder: {e}"),
            })
        })
    }
}

/// A decoder must keep the header's frame layout; silently accepting a changed
/// rate/count would feed analyzers or audio devices the wrong channel stride.
pub(super) fn validate_decoded_spec(
    decoded: &AudioBufferRef<'_>,
    sample_rate: u32,
    channels: usize,
) -> Result<(), AnalysisError> {
    if decoded.spec().rate != sample_rate || decoded.spec().channels.count() != channels {
        return Err(AnalysisError::Decode(
            "stream changed during decoding".into(),
        ));
    }
    Ok(())
}

/// Float PCM may contain NaN or infinity. Reject these at the decode boundary
/// before they poison measurements or reach an audio device.
pub(super) fn validate_pcm_samples(samples: &[f32]) -> Result<(), AnalysisError> {
    if samples.iter().any(|sample| !sample.is_finite()) {
        return Err(AnalysisError::Decode("non-finite PCM sample".into()));
    }
    Ok(())
}

/// A reusable interleaved scratch buffer for decoded packets.
///
/// Symphonia hands back a typed `AudioBufferRef` per packet; every caller
/// needs a flat sample slice. Allocating one buffer per packet would churn
/// the allocator once per ~4096 frames for the whole file, so the buffer is
/// kept and only reallocated when a later packet needs a bigger one (block
/// sizes can vary within a stream).
#[derive(Default)]
pub(super) struct InterleavedBuf<T: Sample = f32> {
    buf: Option<SampleBuffer<T>>,
    frames: u64,
    spec: Option<SignalSpec>,
}

impl<T: Sample + ConvertibleSample> InterleavedBuf<T> {
    pub(super) fn fill(&mut self, decoded: AudioBufferRef<'_>) -> &[T] {
        let needed = decoded.capacity() as u64;
        let spec = *decoded.spec();
        if self.buf.is_none() || needed > self.frames || self.spec != Some(spec) {
            self.buf = Some(SampleBuffer::<T>::new(needed, spec));
            self.frames = needed;
            self.spec = Some(spec);
        }
        // Set on the line above if it was missing, so this cannot be None.
        let buf = self.buf.as_mut().expect("buffer just ensured present");
        buf.copy_interleaved_ref(decoded);
        buf.samples()
    }
}

/// Lightweight header information obtained without decoding the whole file.
#[derive(Debug, Clone)]
pub struct BasicInfo {
    /// Sample rate declared by the header, in Hz.
    pub sample_rate: u32,
    /// Channel count declared by the header.
    pub channels: usize,
    /// Bit depth declared by the header, when the format has one.
    pub bits: Option<u32>,
    /// Human-readable format label (e.g. "FLAC", "DSF").
    pub format: String,
}

/// Read basic stream parameters from a file's header only (fast — no full
/// decode). Used e.g. to caption spectrogram images.
pub fn probe_info(path: &Path) -> Result<BasicInfo, AnalysisError> {
    if let Some(info) = super::additional::probe_info(path)? {
        return Ok(info);
    }
    let probed = probe(path, false)?;
    let codec = codec_label(probed.params.codec);
    // Metadata inspection must not require admission of a native decoder/layout.
    let alac = (probed.params.codec == symphonia::core::codecs::CODEC_TYPE_ALAC)
        .then(|| {
            probed
                .params
                .extra_data
                .as_deref()
                .and_then(aede_audio::decode::read_alac_configuration)
        })
        .flatten();
    let aac = (probed.params.codec == symphonia::core::codecs::CODEC_TYPE_AAC)
        .then(|| {
            probed
                .params
                .extra_data
                .as_deref()
                .and_then(aede_audio::decode::read_aac_lc_configuration)
        })
        .flatten();
    Ok(BasicInfo {
        // Unlike the decode paths, a missing rate or channel count is not
        // fatal here: this only captions an image, and "0" is a better answer
        // than refusing to render the spectrogram at all.
        sample_rate: alac
            .and_then(|c| c.sample_rate)
            .filter(|r| *r > 0)
            .or(aac.map(|c| c.sample_rate))
            .or(probed.params.sample_rate)
            .unwrap_or(0),
        channels: alac
            .map(|c| usize::from(c.channels))
            .filter(|n| *n > 0)
            .or(aac.map(|c| usize::from(c.channels)))
            .or_else(|| probed.params.channels.map(|c| c.count()))
            .unwrap_or(0),
        bits: alac
            .map(|c| u32::from(c.bit_depth))
            .filter(|b| (8..=32).contains(b))
            .or(probed.params.bits_per_sample),
        format: format_label(path, codec),
    })
}

#[cfg(test)]
#[path = "../../tests/unit/decode/probe.rs"]
mod tests;

#[cfg(test)]
#[path = "../../tests/unit/decode/aac.rs"]
mod aac_tests;

/// Admit original CD PCM by the probed codec, never a display label or extension.
pub(crate) fn lossless_cd_source(path: &Path) -> Result<bool, AnalysisError> {
    if let Some(info) = super::additional::probe_info(path)? {
        return Ok(info.format == "APE"
            && info.sample_rate == 44100
            && info.channels == 2
            && info.bits == Some(16));
    }
    let p = probe(path, true)?;
    use symphonia::core::codecs::{
        CODEC_TYPE_ALAC, CODEC_TYPE_FLAC, CODEC_TYPE_PCM_S16BE, CODEC_TYPE_PCM_S16LE,
    };
    Ok(matches!(
        p.params.codec,
        CODEC_TYPE_FLAC | CODEC_TYPE_ALAC | CODEC_TYPE_PCM_S16LE | CODEC_TYPE_PCM_S16BE
    ))
}
