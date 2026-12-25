//! The data types that cross this crate's boundary.
//!
//! Grouped together rather than each living next to the code that fills them
//! in, because they are one thing: the contract between `core`, the Tauri
//! commands and the frontend. `src/types.ts` mirrors this file field for
//! field, and the serialized shapes here are also what a saved JSON report
//! contains — so a change to any of them has to be made in three places at
//! once, and having them in one file is what makes that visible.
//!
//! Serialization notes live with the fields they constrain (see
//! [`FileAnalysis::size_bytes`] for why `serde(default)` matters to old
//! reports).

use serde::{Deserialize, Serialize};

/// Signed extrema of the decoded, normalized PCM samples across all channels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PcmRange {
    /// Lowest sample value, including any excursions below negative full scale.
    pub min: f32,
    /// Highest sample value, including any excursions above positive full scale.
    pub max: f32,
}

/// Information about digital clipping found in a file.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ClippingInfo {
    /// Number of samples at or above the full-scale threshold.
    pub clipped_samples: u64,
    /// Number of clip *events* (runs of >= 3 consecutive full-scale samples).
    pub clip_events: u64,
    /// Peak absolute sample value observed, normalized to [0, 1].
    pub peak: f32,
    /// Peak in dBFS (0.0 == full scale).
    #[serde(deserialize_with = "deserialize_decibel_peak")]
    pub peak_dbfs: f32,
    /// True peak (inter-sample peak) magnitude from 4x oversampling
    /// (BS.1770-style). Can exceed 1.0 when the reconstructed waveform
    /// overshoots full scale between samples.
    pub true_peak: f32,
    /// True peak in dBTP. Positive values are inter-sample "overs": the DAC's
    /// reconstruction filter will clip even though no stored sample does.
    #[serde(deserialize_with = "deserialize_decibel_peak")]
    pub true_peak_dbtp: f32,
    /// `true` when at least one clip event was detected.
    pub clipped: bool,
}

// serde_json writes non-finite floats as null. Silence and decode failures
// have a genuine -infinity dB peak, so recover that value on report import.
fn deserialize_decibel_peak<'de, D>(deserializer: D) -> Result<f32, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<f32>::deserialize(deserializer)?.unwrap_or(f32::NEG_INFINITY))
}

impl ClippingInfo {
    /// The "nothing measured yet" value used to build a [`FileAnalysis`]
    /// skeleton before decoding, and left in place when decoding fails.
    ///
    /// Peaks start at −∞ dB rather than 0: a file that never decoded has no
    /// peak, and 0 dBFS would read as "clipped at full scale".
    pub fn unmeasured() -> Self {
        Self {
            clipped_samples: 0,
            clip_events: 0,
            peak: 0.0,
            peak_dbfs: f32::NEG_INFINITY,
            true_peak: 0.0,
            true_peak_dbtp: f32::NEG_INFINITY,
            clipped: false,
        }
    }
}

/// The complete analysis result for one file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileAnalysis {
    /// Complete ordered album evidence, stored once on its first report row.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album_loudness: Option<serde_json::Value>,
    /// Decoder generation used for these measurements. Missing in legacy reports;
    /// it gates automatic reuse without changing their readability or source date.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decoder_provenance: Option<String>,
    /// Explicit measurement coverage for a partial result. `None` means a
    /// complete legacy/default analysis, including in reports written before this field existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub analyses_run: Option<Vec<String>>,
    /// Absolute path to the analyzed file.
    pub path: String,
    /// File name alone, without its directory (kept alongside `path` since
    /// most UI surfaces show only this).
    pub file_name: String,
    /// Container short name detected from the file's magic bytes (e.g.
    /// "FLAC", "WAV", "MP4"), independent of the file extension.
    pub format: String,
    /// The codec actually carried inside `format`, when that distinction
    /// means something — an MP4 container can hold ALAC or AAC, an OGG can
    /// hold Vorbis or Opus, and `format` alone can't tell those apart. `None`
    /// for single-codec containers (FLAC, DSD) where it would just repeat
    /// `format`, and for codecs the decode path doesn't identify by name
    /// (only the generic Symphonia path populates this; FLAC's fused path and
    /// the DSD/ffmpeg path leave it `None` since their container already says
    /// everything this field would).
    #[serde(default)]
    pub codec: Option<String>,
    /// `true` when the real container disagrees with the file extension
    /// (e.g. a WAV renamed to `.mp3`).
    pub ext_mismatch: bool,
    /// Sample rate the file was decoded at, in Hz.
    pub sample_rate: u32,
    /// Channel count the file was decoded with.
    pub channels: usize,
    /// Declared bit depth for integer PCM sources; `None` for float sources.
    pub declared_bits: Option<u32>,
    /// Track length in seconds.
    pub duration_secs: f64,
    /// Actual decoded PCM frame count (one sample per channel per frame).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub samples_per_channel: Option<u64>,
    /// On-disk size in bytes, straight from the filesystem metadata — the same
    /// number the OS itself reports, never derived from bitrate × duration
    /// (which would drift from what the file manager shows). `0` if the size
    /// could not be read.
    ///
    /// `serde(default)` keeps JSON reports exported before this field existed
    /// loadable: they simply come back with a size of 0.
    #[serde(default)]
    pub size_bytes: u64,
    /// Average bitrate of the audio in kbps, tags and cover art excluded: a
    /// 1 MB cover would otherwise add some 40 kbps to a three-minute track
    /// and make an honest 320 kbps MP3 look different from its estimate.
    /// Formats whose decoder does not report its packets (APE, WavPack, DSD…)
    /// fall back to `size_bytes * 8 / duration_secs`. `None` when the
    /// duration isn't known (e.g. analysis failed before decoding).
    #[serde(default)]
    pub bitrate_kbps: Option<u32>,
    /// Whether this result evaluated the MP3/AAC bandwidth check, even without a hint.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub lossy_bandwidth_checked: bool,
    /// Optional bandwidth hint based on encoded audio packets, separate from authenticity.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lossy_bandwidth_hint: Option<crate::analysis::lossy::BandwidthHint>,
    /// Where the spectrum stops and how abruptly, when it was measured.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub band_edge: Option<crate::analysis::spectrum::BandEdge>,
    /// The bitrate the audio is worth, to compare with [`Self::bitrate_kbps`].
    /// An upper bound read from the bandwidth, never a measurement.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bitrate_estimate: Option<crate::analysis::bitrate_estimate::BitrateEstimate>,
    /// Filesystem modification time, as a Unix timestamp (seconds since the
    /// epoch) — read alongside `size_bytes`, from the same `fs::metadata`
    /// call. `None` if the file's metadata couldn't be read, or the platform
    /// doesn't report a modification time.
    #[serde(default)]
    pub modified_unix: Option<i64>,
    /// Subsecond portion of the source timestamp for recognizing edits within one second.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified_subsec_nanos: Option<u32>,

    /// The three authenticity detections (upscaling / upsampling / transcoding).
    pub detections: crate::analysis::detections::Detections,
    /// Generation of the spectrum and whole-track level measurements.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signal_revision: Option<u32>,
    /// Detected spectral cutoff frequency in Hz.
    pub cutoff_hz: Option<f64>,
    /// Cutoff frequency as a ratio of Nyquist (cutoff / (sample_rate/2)).
    pub cutoff_ratio: Option<f64>,
    /// Frequency at which the cumulative spectral power reaches 85%, in Hz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub spectral_rolloff_85_hz: Option<f64>,

    /// Estimated *effective* bit depth (integer sources only).
    pub real_bit_depth: Option<u32>,
    /// Precision detector used for this row, including authenticity-only scans.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bit_depth_revision: Option<u32>,
    /// Supporting integer precision measurement; absent in older saved reports.
    #[serde(default)]
    pub bit_depth_evidence: Option<crate::analysis::bitdepth::BitDepthEvidence>,
    /// How strongly the audio sits on a lossy codec's quantization lattice,
    /// in `0..1` — the criterion `L` of [`crate::transcode`], maximised over
    /// every alignment, frame, window shape and stereo mode tried, and over
    /// both codecs.
    ///
    /// This is the *evidence*, where `Detections::transcoding` is only the
    /// verdict. Shown as its own column because the two answer different
    /// questions: "is this file transcoded" and "how sure are we". A file at
    /// 0.19 against a 0.031 threshold and one at 0.032 are both "Transcoded",
    /// and they do not deserve the same confidence.
    ///
    /// `None` means the search did not run — an untabulated sample rate, a
    /// file too short, or a decode that failed. **Not** the same as a low
    /// score, and the reason this is an `Option` rather than a `0.0`.
    pub lattice_score: Option<f32>,
    /// `true` when a >= 2 channel file is actually dual-mono.
    pub fake_stereo: Option<bool>,
    /// L/R correlation (-1..1), measured on two-channel audio. Absent for
    /// mono, multichannel or silent-channel files and older saved reports.
    #[serde(default)]
    pub phase_correlation: Option<f32>,
    /// Strongly opposed channels suggest one has inverted polarity.
    /// `None` means no two-channel phase analysis was available.
    #[serde(default)]
    pub phase_inverted: Option<bool>,
    /// Full-stream, unweighted L/R RMS balance for stereo audio. Absent for
    /// silence, unsupported layouts, invalid samples and older saved reports.
    #[serde(default)]
    pub stereo_balance: Option<crate::analysis::stereo::StereoBalance>,
    /// Broadband ratio of Side power to Mid power, for two-channel audio.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stereo_side_mid: Option<crate::analysis::stereo::StereoSideMid>,
    /// Whole-track Mid and Side sums of squared normalized PCM samples.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stereo_mid_side_energy: Option<crate::analysis::stereo::StereoMidSideEnergy>,
    /// High-frequency Side/Mid measurement for qualifying stereo streams.
    /// Missing from mono, unsupported-rate, silent and older reports.
    #[serde(default)]
    pub high_frequency_stereo: Option<crate::analysis::intensity_stereo::HighFrequencyStereo>,
    /// Whole-stream means per decoded channel, including silence. Absent for
    /// empty/invalid/unsupported streams, decode failures and older reports.
    #[serde(default)]
    pub dc_offset: Option<crate::analysis::dc_offset::DcOffset>,
    /// Local and per-band L/R correlation; absent in older reports or when unmeasurable.
    #[serde(default)]
    pub local_phase: Option<crate::analysis::local_phase::LocalPhase>,
    /// Verified quality badge: `Some("Hi-Res")` for > 48 kHz or > 16-bit PCM,
    /// `Some("DSD64")` etc. for DSD — granted only when no detection
    /// invalidates the claim (no upscaling/upsampling/transcoding).
    pub badge: Option<String>,

    /// Clipping / true-peak statistics for this file.
    pub clipping: ClippingInfo,

    /// Unweighted whole-track RMS across all decoded samples, in dBFS.
    /// Unavailable for silence, invalid input and older reports.
    #[serde(default)]
    pub rms_dbfs: Option<f32>,
    /// Extreme normalized samples measured during the clipping check.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pcm_range: Option<PcmRange>,
    /// Unclamped sample peak relative to whole-track RMS, in dB.
    #[serde(default)]
    pub crest_factor_db: Option<f32>,
    /// Quiet-passage levels and the evidence for a noise-floor estimate.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub noise_floor: Option<crate::analysis::noise_floor::NoiseFloor>,
    /// Dynamic-range estimate in dB (peak vs loudest-20% RMS, DR-meter style).
    /// High (>= 12 dB) == dynamic master (Full Dynamic Range editions);
    /// low (< 8 dB) == loudness-war master. `None` when not measurable.
    pub dr_db: Option<f32>,
    /// ITU-R BS.1770-5 integrated loudness in LUFS. Absent for silence, short
    /// files, unsupported channel layouts and older saved reports.
    #[serde(default)]
    pub integrated_lufs: Option<f32>,
    /// Ungated maximum momentary/short-term loudness and real-window positions.
    #[serde(default)]
    pub loudness_peaks: Option<crate::analysis::loudness_peaks::LoudnessPeaks>,
    /// EBU Tech 3342 loudness range in LU. Absent for silence, very short
    /// files, unsupported channel layouts and older saved reports.
    #[serde(default)]
    pub loudness_range_lu: Option<f32>,
    /// Suspected clicks and abrupt digital dropouts, with bounded locations.
    /// Absent for DSD, invalid/short/unsupported streams and older reports.
    #[serde(default)]
    pub discontinuities: Option<crate::analysis::discontinuities::DiscontinuityAnalysis>,

    /// FLAC MD5 signature status. `None` for non-FLAC files (no column shown).
    pub flac_md5: Option<crate::decode::FlacMd5Status>,

    /// MD5 of the **file's bytes**, lowercase hex — tags and cover art
    /// included. Deliberately not the same thing as [`Self::flac_md5`], which
    /// is about the decoded audio; see [`crate::hash`] for the distinction
    /// and why both exist. `None` when the file could not be read.
    #[serde(default)]
    pub file_md5: Option<String>,

    /// CRC32 of the file's bytes, 8 lowercase hex characters — the `.sfv`
    /// variant. `None` when the file could not be read.
    #[serde(default)]
    pub file_crc32: Option<String>,

    /// Populated when analysis failed; other fields hold best-effort defaults.
    pub error: Option<String>,
}

/// A single analyzed folder together with the files it contains.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderReport {
    /// Display path of the scanned root — the dropped/selected folder, or the
    /// first target's parent when individual files were dropped.
    pub root: String,
    /// One entry per analyzed file, in the order the report/exports use.
    pub files: Vec<FileAnalysis>,
    /// `true` if any FLAC files were present (the UI shows the MD5 column then).
    pub has_flac: bool,
}

/// Options controlling how a folder is scanned.
///
/// ```
/// use flaccompagnon_core::ScanOptions;
///
/// // Defaults: recurse, verify FLAC MD5, native DSD64/128 content.
/// let opts = ScanOptions::default();
/// assert!(opts.recursive);
/// assert!(opts.verify_flac_md5);
/// assert!(opts.ffmpeg.is_none());
///
/// // Skim a single folder; native DSD content needs no extra option.
/// let quick = ScanOptions {
///     recursive: false,
///     ..ScanOptions::default()
/// };
/// assert!(!quick.recursive);
/// ```
#[derive(Debug, Clone)]
pub struct ScanOptions {
    /// Recurse into sub-folders.
    pub recursive: bool,
    /// Compare the FLAC MD5 signature against a hash computed during the single
    /// decode pass (near-free, since analysis decodes every sample anyway).
    /// When false, only the signature's presence is reported.
    pub verify_flac_md5: bool,
    /// Legacy optional external decoder setting. Native DSD64/128 mono/stereo
    /// content analysis does not use an external executable.
    pub ffmpeg: Option<String>,
}

impl Default for ScanOptions {
    fn default() -> Self {
        Self {
            recursive: true,
            verify_flac_md5: true,
            ffmpeg: None,
        }
    }
}

/// Errors that can occur while analyzing.
///
/// Note that [`analyze_file`](crate::analyze_file) never surfaces one of these
/// to its caller: a per-file failure belongs in [`FileAnalysis::error`] so a
/// batch can keep going. These travel inside the crate, between the decoders
/// and the pipeline.
#[derive(Debug, thiserror::Error)]
pub enum AnalysisError {
    /// The file could not be read from disk (permissions, missing file, …).
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    /// The file's audio could not be decoded, or its container/header was
    /// malformed.
    #[error("decode error: {0}")]
    Decode(String),
    /// The file's format is recognized but not supported for analysis.
    #[error("unsupported file: {0}")]
    Unsupported(String),
}

#[cfg(test)]
#[path = "../tests/unit/types.rs"]
mod tests;
