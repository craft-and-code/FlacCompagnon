//! Streaming analyzer.
//!
//! The decoder feeds audio one frame at a time (a frame = one sample per
//! channel). Storing an entire album in memory would be wasteful, so every
//! metric is accumulated incrementally:
//!
//! * spectrum      -> Hann-windowed FFT power averaged over channels and windows
//! * dynamics      -> whole-track RMS, crest factor and loud-passage DR
//! * upsampling    -> per-channel average FFT and local MDCT bandwidth evidence
//! * clipping      -> full-scale sample counting with run detection
//! * stereo        -> L-R difference, L/R correlation and mono cancellation
//! * loudness      -> K-weighted integrated LUFS and loudness range
//! * real bitdepth -> exact unused bits and persistent lower-depth integer grids
//!
//! Nothing here depends on a specific file format; [`decode`](crate::decode)
//! adapts each codec to the [`StreamAnalyzer::push_frame`] interface.
//!
//! # Size
//!
//! Over AGENTS.md's 300-line ceiling, deliberately. Each metric already lives
//! in its own module ([`spectrum`], [`clipping`], [`stereo`](super::stereo),
//! [`bitdepth`], [`loudness`](super::loudness), `upsampling`). This module
//! owns the single hot loop that feeds them all from one pass over the samples,
//! plus the state that loop carries. That single pass *is* the design — the
//! whole reason this type exists rather than five independent analyzers is
//! that an album must be read once, not five times. Splitting the loop would
//! hide exactly the thing a reviewer needs to see whole, and any split would
//! be by metric, which is the axis already covered by those modules.

use super::dc_offset::{DcOffset, DcOffsetMeter};
use super::discontinuities::{DiscontinuityAnalysis, DiscontinuityDetector};
use super::dynamics::DynamicsMeter;
use super::intensity_stereo::{HighFrequencyStereo, HighFrequencyStereoMeter};
use super::local_phase::{LocalPhase, LocalPhaseMeter};
use super::loudness_peaks::LoudnessPeaks;
use super::noise_floor::{NoiseFloor, NoiseFloorMeter};
use super::spectrum::{SpectrumMeter, FFT_SIZE};
use super::stereo::{StereoMidSideEnergy, StereoSideMid};
use super::truepeak::TruePeak;
use super::upsampling::UpsamplingMeter;
use super::{bitdepth, clipping, loudness::LoudnessMeter, spectrum};
use crate::types::PcmRange;
use crate::{AnalysisKind as Kind, AnalysisSelection, ClippingInfo};

/// Full-scale detection threshold (normalized). Samples with |value| at or
/// above this are treated as clipped.
pub(crate) const CLIP_THRESHOLD: f32 = 0.9997;

/// Aggregated results produced by [`StreamAnalyzer::finish`].
#[derive(Debug, Clone)]
pub struct AnalysisSummary {
    /// Actual decoded PCM frame count for a complete stream.
    pub samples_per_channel: Option<u64>,
    /// Estimated frequency-response cutoff, in Hz.
    pub cutoff_hz: f64,
    /// [`cutoff_hz`](Self::cutoff_hz) as a fraction of Nyquist (0..1).
    pub cutoff_ratio: f64,
    /// First bin whose cumulative spectral power reaches 85%, in Hz.
    pub spectral_rolloff_85_hz: Option<f64>,
    /// How sharply the level drops at the cutoff (dB). Large == a brick wall.
    pub cliff_db: f32,
    /// Mean level just above the cutoff (dB rel. peak) — the dead-zone depth.
    pub above_db: f32,
    /// Averaged magnitude spectrum in dB, one entry per FFT bin (0..=N/2).
    pub spectrum_db: Vec<f32>,
    /// Clipping / true-peak-ish statistics accumulated over the stream.
    pub clipping: ClippingInfo,
    /// Signed extrema measured during the clipping check.
    pub pcm_range: Option<PcmRange>,
    /// `true` when the left and right channels were identical (or near
    /// enough) for long enough to suggest a mono source duplicated to stereo.
    pub fake_stereo: bool,
    /// Whole-stream correlation of the first two channels when both carry audio.
    pub phase_correlation: Option<f32>,
    /// True when the two channels are strongly opposed across the stream.
    pub phase_inverted: bool,
    /// Unweighted RMS balance, available only for two-channel streams.
    pub stereo_balance: Option<super::stereo::StereoBalance>,
    /// Broadband Side/Mid power ratio for two-channel audio.
    pub stereo_side_mid: Option<StereoSideMid>,
    /// Whole-track sums of squares in normalized Mid/Side PCM.
    pub stereo_mid_side_energy: Option<StereoMidSideEnergy>,
    /// High-frequency Side/Mid measurement for qualifying stereo streams.
    pub high_frequency_stereo: Option<HighFrequencyStereo>,
    /// Whole-stream mean measured independently on each channel.
    pub dc_offset: Option<DcOffset>,
    /// Time-local correlation and frequency-band evidence for stereo streams.
    pub local_phase: Option<LocalPhase>,
    /// Every sample of a nonempty PCM stream was exactly zero on every channel.
    pub digital_silence: bool,
    /// The bit depth actually used by the samples, when it could be
    /// determined from an integer PCM source (`None` for float sources).
    pub real_bit_depth: Option<u32>,
    /// Exact occupied depth and whether the effective depth is a grid estimate.
    pub bit_depth_evidence: Option<bitdepth::BitDepthEvidence>,

    /// Unweighted whole-track RMS across all channels, in dBFS.
    pub rms_dbfs: Option<f32>,
    /// Unclamped sample peak relative to whole-track RMS, in dB.
    pub crest_factor_db: Option<f32>,
    /// Quiet-passage levels and the evidence for a noise-floor estimate.
    pub noise_floor: Option<NoiseFloor>,
    /// Dynamic-range estimate in dB: peak level vs the RMS of the loudest 20%
    /// of ~3 s blocks (crest factor of the loud passages, DR-meter style).
    /// High values (>= 12 dB) indicate a dynamic master; low values (< 8 dB)
    /// a loudness-war master. `None` for silent or extremely short streams.
    pub dr_db: Option<f32>,
    /// EBU R 128 integrated loudness, in LUFS; absent when unmeasurable.
    pub integrated_lufs: Option<f32>,
    /// Maximum momentary and short-term loudness over real-audio windows.
    pub loudness_peaks: Option<LoudnessPeaks>,
    /// EBU Tech 3342 loudness range, in LU; absent when unmeasurable.
    pub loudness_range_lu: Option<f32>,
    /// Suspected short pulses and digital dropouts; absent if unmeasurable.
    pub discontinuities: Option<DiscontinuityAnalysis>,

    /// Highest active-channel spectral edge as a fraction of Nyquist.
    /// The three mdct_* field names predate the averaged FFT measurement.
    pub mdct_cutoff_ratio: Option<f64>,
    /// Loudest channel residual in dB relative to the local passband.
    pub mdct_dead_db: Option<f32>,
    /// Lowest fraction of active windows supporting a persistent edge per channel.
    pub mdct_dead_fraction: Option<f32>,

    /// Legacy detector result, retained for API compatibility. Always `None`;
    /// transcoding is now evaluated by `crate::transcode` in the pipeline.
    pub requant_rate: Option<f32>,
}

impl AnalysisSummary {
    /// The FFT size [`spectrum_db`](Self::spectrum_db) was produced with.
    ///
    /// The spectrum holds bins `0..=N/2` (a real FFT's non-redundant half), so
    /// `N` is recovered as `(len - 1) * 2`. Callers need it to turn a bin index
    /// back into a frequency; it lives here rather than being re-derived at
    /// each call site, where the off-by-one is easy to get wrong and silently
    /// shifts every frequency band that depends on it.
    pub fn fft_size(&self) -> usize {
        self.spectrum_db.len().saturating_sub(1) * 2
    }
}

/// Incremental audio analyzer.
pub struct StreamAnalyzer {
    channels: usize,
    selection: AnalysisSelection,

    spectrum: Option<SpectrumMeter>,
    dynamics: Option<DynamicsMeter>,
    noise_floor: Option<NoiseFloorMeter>,

    // --- clipping ---
    clip_state: clipping::ClipState,
    true_peak: Option<TruePeak>,
    loudness: Option<LoudnessMeter>,
    discontinuities: Option<DiscontinuityDetector>,
    high_frequency_stereo: Option<HighFrequencyStereoMeter>,
    dc_offset: Option<DcOffsetMeter>,
    local_phase: Option<LocalPhaseMeter>,

    // --- stereo relationship ---
    diff_energy: f64,
    mid_energy: f64,
    l_energy: f64,
    r_energy: f64,
    cross_energy: f64,
    identical_frames: u64,
    total_frames: u64,
    stream_valid: bool,

    // --- bit depth ---
    all_zero: bool,
    bit_depth: Option<bitdepth::BitDepthAnalyzer>,

    upsampling: Option<UpsamplingMeter>,
}

impl StreamAnalyzer {
    /// Start a fresh analysis for a stream with `channels` audio channels.
    pub fn new(channels: usize, sample_rate: u32) -> Self {
        Self::new_selected(channels, sample_rate, AnalysisSelection::all())
    }

    /// Build only the meters needed by the selection and its dependencies.
    pub fn new_selected(channels: usize, sample_rate: u32, selection: AnalysisSelection) -> Self {
        Self {
            channels: channels.max(1),
            selection,
            spectrum: selection
                .spectrum()
                .then(|| SpectrumMeter::new(channels.max(1))),
            dynamics: selection
                .enabled(Kind::Dynamics)
                .then(DynamicsMeter::default),
            noise_floor: selection
                .enabled(Kind::NoiseFloor)
                .then(|| NoiseFloorMeter::new(sample_rate, channels))
                .flatten(),
            clip_state: clipping::ClipState::new(CLIP_THRESHOLD),
            true_peak: (selection.enabled(Kind::Clipping)).then(|| TruePeak::new(channels.max(1))),
            loudness: (selection.enabled(Kind::Loudness))
                .then(|| LoudnessMeter::new(sample_rate, channels))
                .flatten(),
            discontinuities: (selection.enabled(Kind::Clicks) || selection.enabled(Kind::Dropouts))
                .then(|| {
                    DiscontinuityDetector::new_selected(
                        sample_rate,
                        channels,
                        selection.enabled(Kind::Clicks),
                        selection.enabled(Kind::Dropouts),
                    )
                })
                .flatten(),
            high_frequency_stereo: (selection.enabled(Kind::HfStereo))
                .then(|| HighFrequencyStereoMeter::new(sample_rate, channels))
                .flatten(),
            dc_offset: (selection.enabled(Kind::DcOffset))
                .then(|| DcOffsetMeter::new(channels))
                .flatten(),
            local_phase: (selection.enabled(Kind::Phase))
                .then(|| LocalPhaseMeter::new(sample_rate, channels))
                .flatten(),
            diff_energy: 0.0,
            mid_energy: 0.0,
            l_energy: 0.0,
            r_energy: 0.0,
            cross_energy: 0.0,
            identical_frames: 0,
            total_frames: 0,
            stream_valid: true,
            all_zero: true,
            bit_depth: selection
                .bit_depth()
                .then(|| bitdepth::BitDepthAnalyzer::new(channels.max(1))),
            upsampling: (selection.enabled(Kind::Authenticity)
                && sample_rate > super::detections::HIRES_RATE
                && channels > 0)
                .then(|| UpsamplingMeter::new(channels)),
        }
    }

    /// Push one frame of normalized-float samples (`samples.len() == channels`),
    /// optionally accompanied by the raw integer sample values for the same
    /// frame (used for effective bit-depth estimation).
    pub fn push_frame(&mut self, samples: &[f32], int_samples: Option<&[i32]>) {
        // Check the decoded stream directly, even when peak reporting is disabled.
        if self.all_zero {
            self.all_zero = samples.len() == self.channels
                && samples.iter().all(|&sample| sample == 0.0)
                && int_samples.is_none_or(|frame| {
                    frame.len() == self.channels && frame.iter().all(|&sample| sample == 0)
                });
        }
        // A malformed tail invalidates whole-track PCM and channel evidence. Other
        // measurements handle missing samples independently.
        if self.stream_valid
            && (samples.len() != self.channels || samples.iter().any(|s| !s.is_finite()))
        {
            self.stream_valid = false;
            self.upsampling = None;
            self.spectrum = None;
            self.dynamics = None;
            self.noise_floor = None;
        }
        if let Some(loudness) = &mut self.loudness {
            loudness.push_frame(samples);
        }
        if let Some(phase) = &mut self.local_phase {
            phase.push_frame(samples);
        }
        if let Some(dc_offset) = &mut self.dc_offset {
            dc_offset.push_frame(samples);
        }
        if let Some(meter) = &mut self.upsampling {
            meter.push_frame(samples);
        }
        if samples.is_empty() {
            return;
        }
        self.total_frames += 1;

        if self.selection.enabled(Kind::Clipping) {
            self.clip_state.push_frame(samples);
        } else if self.selection.sample_peak() {
            for &sample in samples {
                self.clip_state.push_peak(sample);
            }
        }
        if let Some(meter) = &mut self.dynamics {
            meter.push_frame(samples);
        }
        if let Some(meter) = &mut self.noise_floor {
            meter.push_frame(samples);
        }
        if let Some(true_peak) = &mut self.true_peak {
            true_peak.push_frame(samples);
        }
        if let Some(discontinuities) = &mut self.discontinuities {
            discontinuities.push_frame(samples);
        }
        if let Some(high_frequency_stereo) = &mut self.high_frequency_stereo {
            high_frequency_stereo.push_frame(samples);
        }

        // Stereo difference energy (first two channels).
        if self.selection.stereo() && self.channels >= 2 && samples.len() >= 2 {
            let l = samples[0] as f64;
            let r = samples[1] as f64;
            self.l_energy += l * l;
            self.r_energy += r * r;
            if self.selection.enabled(Kind::Stereo) {
                let d = l - r;
                self.diff_energy += d * d;
                if self.channels == 2 {
                    // Sum the squared Mid samples directly so near-perfect
                    // cancellation does not lose precision in the energies.
                    let mid = l + r;
                    self.mid_energy += mid * mid;
                }
                if l == r {
                    self.identical_frames += 1;
                }
            }
            if self.selection.enabled(Kind::Phase) {
                self.cross_energy += l * r;
            }
        }

        if let Some(depth) = &mut self.bit_depth {
            depth.push_frame(int_samples);
        }
        if let Some(meter) = &mut self.spectrum {
            meter.push_frame(samples);
        }
    }

    /// Only meaningful once every channel of every frame has been decoded.
    pub(crate) fn is_digital_silence(&self) -> bool {
        self.total_frames > 0 && self.all_zero
    }

    /// Finalize and compute all summary metrics for a stream at `sample_rate`.
    /// `declared_bits` is the container's stated integer bit depth (if any) and
    /// is used to bound the effective bit-depth estimate.
    pub fn finish(mut self, sample_rate: u32, declared_bits: Option<u32>) -> AnalysisSummary {
        let digital_silence = self.is_digital_silence();
        let (spectrum_db, spectral_rolloff_85_hz) = self
            .spectrum
            .map(|meter| meter.finish(sample_rate))
            .unwrap_or_default();
        let (cutoff_hz, cutoff_ratio, cliff_db, above_db) = if !spectrum_db.is_empty() {
            let (hz, ratio) = spectrum::detect_cutoff(&spectrum_db, sample_rate, FFT_SIZE);
            let (cliff, above) = spectrum::cutoff_context(&spectrum_db, sample_rate, FFT_SIZE, hz);
            (hz, ratio, cliff, above)
        } else {
            (0.0, 0.0, 0.0, 0.0)
        };

        let dynamics = self
            .dynamics
            .map(|meter| meter.finish(self.clip_state.unclamped_peak(), self.total_frames))
            .unwrap_or_default();
        let pcm_range = self.clip_state.pcm_range().filter(|_| self.stream_valid);
        let mut clipping = if self.selection.sample_peak() {
            self.clip_state.finish(self.channels, self.total_frames)
        } else {
            ClippingInfo::unmeasured()
        };
        // True peak from the 4x-oversampled stream. It can legitimately sit a
        // hair above the sample peak on any material, and above 1.0 (positive
        // dBTP) on loud masters — that's the inter-sample clipping signal.
        if let Some(true_peak) = &mut self.true_peak {
            true_peak.flush_tail();
            clipping.true_peak = true_peak.peak();
            clipping.true_peak_dbtp = true_peak.peak_dbtp();
        }

        let fake_stereo =
            if self.stream_valid && self.selection.enabled(Kind::Stereo) && self.channels >= 2 {
                super::stereo::is_fake(
                    self.diff_energy,
                    self.l_energy,
                    self.r_energy,
                    self.identical_frames,
                    self.total_frames,
                )
            } else {
                false
            };
        let phase = (self.stream_valid && self.selection.enabled(Kind::Phase))
            .then(|| super::stereo::analyze_phase(self.l_energy, self.r_energy, self.cross_energy));
        let high_frequency_stereo = self
            .high_frequency_stereo
            .take()
            .and_then(HighFrequencyStereoMeter::finish);

        let measured_depth = self.bit_depth.and_then(|depth| depth.finish(declared_bits));
        let real_bit_depth = measured_depth.map(|(bits, _)| bits);
        let bit_depth_evidence = measured_depth.map(|(_, evidence)| evidence);

        let bandwidth = self
            .upsampling
            .map(UpsamplingMeter::finish)
            .unwrap_or_default();

        // Capture programme loudness and M/S maxima before LRA appends 1.5 s of
        // analysis-only silence for its centred 3 s tail windows.
        let integrated_lufs = self
            .loudness
            .as_ref()
            .and_then(LoudnessMeter::integrated_lufs);
        let loudness_peaks = self.loudness.as_ref().and_then(LoudnessMeter::peaks);
        let loudness_range_lu = self
            .loudness
            .take()
            .and_then(LoudnessMeter::loudness_range_lu);

        let stereo =
            self.stream_valid && self.selection.enabled(Kind::Stereo) && self.channels == 2;
        let stereo_mid_side_energy = if stereo && self.total_frames > 0 {
            StereoMidSideEnergy::from_sum_and_difference(self.mid_energy, self.diff_energy)
        } else {
            None
        };

        AnalysisSummary {
            samples_per_channel: (self.stream_valid && self.total_frames > 0)
                .then_some(self.total_frames),
            cutoff_hz,
            cutoff_ratio,
            spectral_rolloff_85_hz,
            cliff_db,
            above_db,
            spectrum_db,
            clipping,
            pcm_range,
            fake_stereo,
            phase_correlation: phase.as_ref().and_then(|phase| phase.correlation),
            phase_inverted: phase.is_some_and(|phase| phase.likely_inverted),
            stereo_balance: if stereo {
                super::stereo::analyze_balance(self.l_energy, self.r_energy)
            } else {
                None
            },
            stereo_side_mid: stereo_mid_side_energy.and_then(StereoMidSideEnergy::ratio),
            stereo_mid_side_energy,
            high_frequency_stereo,
            dc_offset: self.dc_offset.take().and_then(DcOffsetMeter::finish),
            local_phase: self.local_phase.take().and_then(LocalPhaseMeter::finish),
            digital_silence,
            real_bit_depth,
            bit_depth_evidence,
            dr_db: dynamics.dr_db,
            rms_dbfs: dynamics.rms_dbfs,
            crest_factor_db: dynamics.crest_factor_db,
            noise_floor: self.noise_floor.map(NoiseFloorMeter::finish),
            integrated_lufs,
            loudness_peaks,
            loudness_range_lu,
            discontinuities: self
                .discontinuities
                .take()
                .and_then(DiscontinuityDetector::finish),
            mdct_cutoff_ratio: bandwidth.cutoff_ratio,
            mdct_dead_db: bandwidth.dead_db,
            mdct_dead_fraction: bandwidth.dead_fraction,
            requant_rate: None,
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/analysis/analyzer.rs"]
mod tests;
