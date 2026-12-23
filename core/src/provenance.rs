//! Decoder and measurement generations for reuse, separate from the JSON report schema.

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

/// Transcoding detector that judges a peak against the file's other alignments
/// and searches both AAC window families. Rows without it used a fixed score
/// threshold, which flagged some tonal lossless audio and missed KBD-coded AAC.
pub const TRANSCODE_REVISION: u32 = 2;

/// Older rows remain readable, but their lattice verdict can't answer a fresh
/// authenticity request. Rows the search never covered (lossy files, high
/// sample rates) carry no lattice score and have nothing to refresh.
pub fn transcode_is_current(
    lattice_searched: bool,
    revision: Option<u32>,
    selection: crate::AnalysisSelection,
) -> bool {
    !lattice_searched
        || !selection.enabled(crate::AnalysisKind::Authenticity)
        || revision == Some(TRANSCODE_REVISION)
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
