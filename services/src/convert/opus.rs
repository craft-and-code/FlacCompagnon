//! Opus encoding: `audiopus` (vendors `libopus` via `audiopus_sys`, no
//! system library needed) produces raw Opus packets; this module also mixes
//! them into an Ogg container by hand (RFC 7845, "Ogg Opus"), using the
//! generic `ogg` crate's page writer — `audiopus` only speaks the codec, not
//! the container a `.opus` file actually needs in order to be playable at
//! all.
//!
//! Opus accepts fixed codec clocks; file exports use 48 kHz. Sources at
//! another rate pass through Aède's shared bandlimited converter, keeping
//! ultrasound from folding into the audible band before lossy encoding.

use std::{borrow::Cow, path::Path};

use audiopus::coder::Encoder;
use audiopus::{Application, Bitrate, Channels, SampleRate};
use ogg::writing::{PacketWriteEndInfo, PacketWriter};

use super::ConvertError;
use crate::decode::PcmAudio;

const OPUS_SAMPLE_RATE: u32 = 48_000;
/// 20ms frames — the size most Opus encoders default to, and a reasonable
/// balance of overhead vs. flexibility for a file being written to disk
/// rather than streamed (there's no real-time latency constraint either
/// way).
const FRAME_MS: u32 = 20;
const FRAME_SAMPLES_PER_CHANNEL: usize = (OPUS_SAMPLE_RATE * FRAME_MS / 1000) as usize;
/// Opus's own documented worst case for a packet at this frame size.
const MAX_PACKET_BYTES: usize = 4000;
/// Every page in one logical Ogg stream shares one serial number; this file
/// never holds more than one stream, so a fixed constant is enough.
const OGG_SERIAL: u32 = 1;

/// Encode `pcm` as Ogg Opus to `dest`, at `bitrate_kbps`.
pub(super) fn encode(pcm: &PcmAudio, dest: &Path, bitrate_kbps: u32) -> Result<(), ConvertError> {
    let name = || dest.display().to_string();
    let bitrate_bps = bitrate_kbps
        .checked_mul(1000)
        .and_then(|value| i32::try_from(value).ok())
        .ok_or_else(|| {
            ConvertError::Encode(
                name(),
                "Opus bitrate exceeds the supported integer range".into(),
            )
        })?;

    let channels_enum = match pcm.channels {
        1 => Channels::Mono,
        2 => Channels::Stereo,
        n => {
            return Err(ConvertError::Unsupported(
                name(),
                format!("Opus only supports mono or stereo here (got {n} channels)"),
            ))
        }
    };

    let resampled = if pcm.sample_rate == OPUS_SAMPLE_RATE {
        Cow::Borrowed(pcm.samples.as_slice())
    } else {
        Cow::Owned(
            super::resample_pcm(
                &pcm.samples,
                pcm.channels,
                pcm.sample_rate,
                OPUS_SAMPLE_RATE,
            )
            .map_err(|e| ConvertError::Encode(name(), e))?,
        )
    };

    let mut encoder = Encoder::new(SampleRate::Hz48000, channels_enum, Application::Audio)
        .map_err(|e| ConvertError::Encode(name(), e.to_string()))?;
    encoder
        .set_bitrate(Bitrate::BitsPerSecond(bitrate_bps))
        .map_err(|e| ConvertError::Encode(name(), e.to_string()))?;
    // Opus's own algorithmic delay — folded into the granule position so a
    // decoder can compensate for it, per RFC 7845 §4.
    let pre_skip = u16::try_from(
        encoder
            .lookahead()
            .map_err(|e| ConvertError::Encode(name(), e.to_string()))?,
    )
    .map_err(|_| ConvertError::Encode(name(), "Opus delay exceeds header range".into()))?;

    let file = std::fs::File::create(dest).map_err(|e| ConvertError::Io(name(), e.to_string()))?;
    let mut writer = PacketWriter::new(file);
    write_header_pages(&mut writer, pcm.channels as u8, pre_skip, pcm.sample_rate)
        .map_err(|e| ConvertError::Io(name(), e.to_string()))?;

    let frame_len = FRAME_SAMPLES_PER_CHANNEL * pcm.channels;
    let mut out_buf = vec![0u8; MAX_PACKET_BYTES];
    let source_frames = resampled.len() / pcm.channels;
    // Encode the algorithmic tail as well as the source: omitting it loses the
    // final samples after pre-skip, especially at exact packet boundaries.
    let total_frames = source_frames
        .checked_add(usize::from(pre_skip))
        .ok_or_else(|| ConvertError::Encode(name(), "Opus frame count overflow".into()))?
        .div_ceil(FRAME_SAMPLES_PER_CHANNEL)
        .max(1);
    let mut padded = vec![0.0; frame_len];

    for frame_index in 0..total_frames {
        let start = frame_index * frame_len;
        let end = (start + frame_len).min(resampled.len());
        let samples = resampled.get(start..end).unwrap_or(&[]);
        // Pads only the final, partial frame with silence — Opus frames must
        // all be the same fixed length; a player trims this back out using
        // the stream's final granule position, which stays at the *true*
        // sample count below rather than following this padding.
        let frame = if samples.len() == frame_len {
            samples
        } else {
            padded.fill(0.0);
            if let Some(prefix) = padded.get_mut(..samples.len()) {
                prefix.copy_from_slice(samples);
            }
            &padded
        };

        let n = encoder
            .encode_float(frame, &mut out_buf)
            .map_err(|e| ConvertError::Encode(name(), e.to_string()))?;

        let is_last = frame_index + 1 == total_frames;
        let samples_encoded = if is_last {
            source_frames as u64 + u64::from(pre_skip)
        } else {
            (frame_index as u64 + 1) * FRAME_SAMPLES_PER_CHANNEL as u64
        };
        let end_info = if is_last {
            PacketWriteEndInfo::EndStream
        } else {
            PacketWriteEndInfo::NormalPacket
        };
        writer
            .write_packet(out_buf[..n].to_vec(), OGG_SERIAL, end_info, samples_encoded)
            .map_err(|e| ConvertError::Io(name(), e.to_string()))?;
    }

    Ok(())
}

/// Writes the two mandatory header pages an Ogg Opus stream opens with (RFC
/// 7845 §5.1/§5.2): `OpusHead` (channel count, pre-skip, the source's own
/// sample rate as an informational field only — decoders always run at
/// 48kHz internally) and `OpusTags` (just a vendor string; no comments —
/// track tags live in the file's own tag system, not duplicated into the
/// Opus stream itself). Each gets its own page per spec
/// (`PacketWriteEndInfo::EndPage`).
fn write_header_pages(
    writer: &mut PacketWriter<std::fs::File>,
    channels: u8,
    pre_skip: u16,
    input_sample_rate: u32,
) -> std::io::Result<()> {
    let mut head = Vec::with_capacity(19);
    head.extend_from_slice(b"OpusHead");
    head.push(1); // version
    head.push(channels);
    head.extend_from_slice(&pre_skip.to_le_bytes());
    head.extend_from_slice(&input_sample_rate.to_le_bytes());
    head.extend_from_slice(&0i16.to_le_bytes()); // output gain
    head.push(0); // channel mapping family 0: mono/stereo, no mapping table
    writer.write_packet(head, OGG_SERIAL, PacketWriteEndInfo::EndPage, 0)?;

    let vendor = b"FlacCompagnon";
    let mut tags = Vec::with_capacity(8 + 4 + vendor.len() + 4);
    tags.extend_from_slice(b"OpusTags");
    tags.extend_from_slice(&(vendor.len() as u32).to_le_bytes());
    tags.extend_from_slice(vendor);
    tags.extend_from_slice(&0u32.to_le_bytes()); // zero user comments
    writer.write_packet(tags, OGG_SERIAL, PacketWriteEndInfo::EndPage, 0)
}

#[cfg(test)]
#[path = "../../tests/unit/convert/opus.rs"]
mod tests;
