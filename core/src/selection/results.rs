//! Keep unrequested measurements out of selected results and reused reports.
use super::{lacks_native_integer_samples, AnalysisKind as Kind, AnalysisSelection};
use crate::{ClippingInfo, Detections, FileAnalysis};

impl FileAnalysis {
    /// Whether a saved result covers every requested measurement. Missing
    /// coverage metadata denotes a complete report from the legacy API.
    pub fn covers_selection(&self, selection: AnalysisSelection) -> bool {
        self.analyses_run.as_ref().is_none_or(|names| {
            AnalysisSelection::from_names(names).is_ok_and(|saved| {
                saved.covers_for_profile(selection, self.codec.as_deref(), self.declared_bits)
            })
        })
    }

    /// Clipping measurements retained in a report, if the check yielded a result.
    pub fn measured_clipping(&self) -> Option<&ClippingInfo> {
        let clipping = AnalysisSelection(1 << Kind::Clipping as u16);
        if self.error.is_some() || self.is_dsd_header_only() || !self.covers_selection(clipping) {
            return None;
        }
        let result = &self.clipping;
        // The default counters look like measured silence. Older reports
        // can establish a measurement through a peak or the silence verdict.
        (self.pcm_range.is_some()
            || result.peak > 0.0
            || result.peak_dbfs.is_finite()
            || result.true_peak_dbtp.is_finite()
            || result.clipped_samples > 0
            || result.clip_events > 0
            || self.detections.is_digital_silence())
        .then_some(result)
    }

    /// Retain only requested measurements, including when reusing a richer
    /// cache. Dependencies used internally are not advertised as requested analyses.
    pub fn restrict_to(&mut self, requested: AnalysisSelection) {
        let selection = if let Some(names) = &self.analyses_run {
            requested
                .intersection(AnalysisSelection::from_names(names).unwrap_or(AnalysisSelection(0)))
        } else {
            requested
        };
        self.analyses_run = (!selection.is_full()).then(|| selection.names());
        if !selection.enabled(Kind::Authenticity) {
            self.detections = Detections::not_analyzed();
            self.detections.detail = if requested.enabled(Kind::Authenticity)
                && lacks_native_integer_samples(self.codec.as_deref(), self.declared_bits)
            {
                "Signal measurements use decoded PCM. Original integer bit-depth and full authenticity checks are unavailable for this codec profile."
            } else {
                "Authenticity analysis was not requested."
            }.into();
            self.lattice_score = None;
            // This badge records a container inspection, so it remains
            // useful even when an authenticity check was not requested.
            if !self.is_dsd_header_only() {
                self.badge = None;
            }
        }
        if !selection.enabled(Kind::Spectrum) {
            self.cutoff_hz = None;
            self.cutoff_ratio = None;
            self.spectral_rolloff_85_hz = None;
            self.band_edge = None;
            self.lossy_bandwidth_checked = false;
            self.lossy_bandwidth_hint = None;
        }
        if !selection.enabled(Kind::BitDepth) {
            self.real_bit_depth = None;
            self.bit_depth_evidence = None;
        }
        if !selection.enabled(Kind::Stereo) {
            self.fake_stereo = None;
            self.stereo_balance = None;
            self.stereo_side_mid = None;
            self.stereo_mid_side_energy = None;
        }
        if !selection.enabled(Kind::Phase) {
            self.phase_correlation = None;
            self.phase_inverted = None;
            self.local_phase = None;
        }
        if !selection.enabled(Kind::HfStereo) {
            self.high_frequency_stereo = None;
        }
        if !selection.enabled(Kind::DcOffset) {
            self.dc_offset = None;
        }
        if !selection.enabled(Kind::Clipping) {
            self.clipping = ClippingInfo::unmeasured();
            self.pcm_range = None;
        }
        if !selection.enabled(Kind::Dynamics) {
            self.dr_db = None;
            self.rms_dbfs = None;
            self.crest_factor_db = None;
        }
        if !selection.enabled(Kind::Loudness) {
            self.album_loudness = None;
            self.integrated_lufs = None;
            self.loudness_peaks = None;
            self.loudness_range_lu = None;
        }
        if !selection.enabled(Kind::NoiseFloor) {
            self.noise_floor = None;
        }
        if !selection.enabled(Kind::Clicks) && !selection.enabled(Kind::Dropouts) {
            self.discontinuities = None;
        } else if let Some(discontinuities) = &mut self.discontinuities {
            if !selection.enabled(Kind::Clicks) {
                discontinuities.clicks = Default::default();
            }
            if !selection.enabled(Kind::Dropouts) {
                discontinuities.dropouts = Default::default();
            }
        }
        if !selection.enabled(Kind::FlacMd5) {
            self.flac_md5 = None;
        }
        if !selection.enabled(Kind::Fingerprints) {
            self.file_md5 = None;
            self.file_crc32 = None;
        }
        self.mark_lossy_codec();
        self.refresh_bitrate_estimate();
    }
}
