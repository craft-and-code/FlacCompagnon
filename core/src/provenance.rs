//! Decoder and measurement generations for reuse, separate from the JSON report schema.

/// First generation that recovers impulses erased by the start of the Hann window.
pub const SIGNAL_REVISION: u32 = 10;

/// Check reuse when only the generation and channel count are available.
pub fn signal_is_current(
    channels: usize,
    revision: Option<u32>,
    selection: crate::AnalysisSelection,
) -> bool {
    signal_is_current_with_spectrum(channels, revision, selection, None, None)
}

/// Reuse earlier spectra with a measured rolloff. Before revision 9, also
/// require a complete window because the shorter windows had different tapers.
pub fn signal_is_current_with_spectrum(
    channels: usize,
    revision: Option<u32>,
    selection: crate::AnalysisSelection,
    samples_per_channel: Option<u64>,
    rolloff_hz: Option<f64>,
) -> bool {
    use crate::AnalysisKind;
    if revision == Some(SIGNAL_REVISION) || !selection.audio() {
        return true;
    }
    let measured_spectrum = rolloff_hz.is_some_and(|hz| hz.is_finite() && hz >= 0.0)
        && (revision == Some(9)
            || samples_per_channel
                .is_some_and(|n| n >= crate::analysis::spectrum::FFT_SIZE as u64));
    if selection.spectrum() && !measured_spectrum {
        return false;
    }
    if matches!(revision, Some(8 | 9)) {
        return true;
    }
    if revision == Some(7) {
        return channels > 1 || !selection.enabled(AnalysisKind::Authenticity);
    }
    if selection.enabled(AnalysisKind::Authenticity) {
        return false;
    }
    if revision == Some(6) {
        return true;
    }
    if selection.enabled(AnalysisKind::Spectrum) {
        return false;
    }
    let needs_mid_side_energy = channels == 2 && selection.enabled(AnalysisKind::Stereo);
    match revision {
        Some(5) => true,
        Some(4) => !needs_mid_side_energy,
        Some(3) => !needs_mid_side_energy && !selection.enabled(AnalysisKind::NoiseFloor),
        _ => false,
    }
}

/// First detector revision that checks shaped noise beyond the narrow grid.
pub const BIT_DEPTH_REVISION: u32 = 2;

/// Older 24-bit rows remain readable, but can't answer a fresh precision
/// or authenticity request. Other measurements can still be reused.
pub fn depth_is_current(
    declared_bits: Option<u32>,
    revision: Option<u32>,
    selection: crate::AnalysisSelection,
) -> bool {
    declared_bits != Some(24) || !selection.bit_depth() || revision == Some(BIT_DEPTH_REVISION)
}

/// Revision of the corrected floating-point WavPack scale and ALAC channel order.
/// This identifies software measurement provenance, not source integrity or DAC output.
pub const DECODER_PROVENANCE: &str = "wavpack-float-v2-alac-order-v2";

/// Native DSD/DST/SACD content qualification, distinct from old header-only rows.
pub const NATIVE_DISC_PROVENANCE: &str = "native-dsd-dst-sacd-v1";

/// Whether retained measurements may be reused after the decoder corrections.
/// Unaffected legacy formats remain reusable; affected old rows remain readable
/// but need a fresh decode before becoming current measurements again.
pub fn decoder_is_current(
    format: &str,
    codec: Option<&str>,
    channels: usize,
    declared_bits: Option<u32>,
    provenance: Option<&str>,
) -> bool {
    let named = |name: &str| {
        format.eq_ignore_ascii_case(name)
            || codec.is_some_and(|codec| codec.eq_ignore_ascii_case(name))
    };
    if format.to_ascii_uppercase().starts_with("DSD")
        || named("SACD")
        || named("DFF")
        || named("DSF")
    {
        return provenance == Some(NATIVE_DISC_PROVENANCE);
    }
    let affected = (named("WavPack") && declared_bits.is_none())
        || ((named("ALAC") || format.eq_ignore_ascii_case("ALAC/MP4")) && channels > 2);
    !affected || provenance == Some(DECODER_PROVENANCE)
}

impl crate::FileAnalysis {
    /// Whether this retained row uses the current decoder for its affected codec/profile.
    pub fn decoder_is_current(&self) -> bool {
        decoder_is_current(
            &self.format,
            self.codec.as_deref(),
            self.channels,
            self.declared_bits,
            self.decoder_provenance.as_deref(),
        )
    }
}

#[cfg(test)]
#[path = "../tests/unit/provenance.rs"]
mod tests;
