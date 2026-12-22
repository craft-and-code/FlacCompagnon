//! What the inspector learns while opening a track, before any transform.

use super::envelope::Envelope;
use serde::Serialize;

/// A representative clipped plateau onset. Channels are numbered from one.
#[derive(Clone, Serialize)]
pub struct Clip {
    pub(super) start: f64,
    pub(super) channel: usize,
}

/// Location of the reconstructed maximum, plus the first 256 clipping onsets.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Peaks {
    pub(super) clips: Vec<Clip>,
    pub(super) count: u64,
    pub(super) peak: f32,
    pub(super) true_peak: f32,
    pub(super) time: f64,
    pub(super) channel: usize,
}

/// Data needed to navigate before picking a transform.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub(super) sample_rate: u32,
    pub(super) number_of_channels: usize,
    pub(super) duration: f64,
    pub(super) peaks: Peaks,
    pub(super) overview: Envelope,
    pub(super) digest: String,
    pub(super) crc: String,
}

impl Overview {
    /// Exact length in seconds, from the decoded frames.
    pub fn duration(&self) -> f64 {
        self.duration
    }

    /// The decoded sample rate in Hz.
    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    /// CRC32 of the file that supplied the decoded signal.
    pub fn file_crc32(&self) -> &str {
        &self.crc
    }

    /// The whole track's waveform envelope.
    pub fn waveform(&self) -> &Envelope {
        &self.overview
    }
}
