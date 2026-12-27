use super::*;

#[test]
fn only_affected_legacy_codec_profiles_require_current_provenance() {
    for old in [None, Some("earlier-decoder")] {
        assert!(!decoder_is_current("WavPack", None, 2, None, old));
        assert!(!decoder_is_current("MP4", Some("ALAC"), 6, Some(24), old));
        assert!(!decoder_is_current("ALAC/MP4", None, 3, Some(16), old));
        assert!(decoder_is_current("WavPack", None, 2, Some(24), old));
        assert!(decoder_is_current("MP4", Some("ALAC"), 2, Some(24), old));
        assert!(decoder_is_current("FLAC", None, 2, Some(16), old));
        assert!(decoder_is_current("WAV", None, 2, None, old));
    }
    for (format, codec, channels, bits) in [
        ("WavPack", None, 2, None),
        ("MP4", Some("ALAC"), 8, Some(24)),
    ] {
        assert!(decoder_is_current(
            format,
            codec,
            channels,
            bits,
            Some(DECODER_PROVENANCE)
        ));
    }
}

#[test]
fn old_passage_search_is_recomputed_only_when_authenticity_is_requested() {
    use crate::AnalysisSelection;
    let auth = AnalysisSelection::from_names(["authenticity"]).unwrap();
    let spectral = AnalysisSelection::from_names(["spectrum"]).unwrap();
    assert!(!signal_is_current(2, Some(6), auth));
    assert!(signal_is_current(2, Some(6), spectral));
    assert!(signal_is_current(2, Some(SIGNAL_REVISION), auth));
}

#[test]
fn mono_mp3_contrast_refreshes_only_single_channel_authenticity() {
    use crate::AnalysisSelection;
    let auth = AnalysisSelection::from_names(["authenticity"]).unwrap();
    let spectral = AnalysisSelection::from_names(["spectrum"]).unwrap();
    assert!(!signal_is_current(1, Some(7), auth));
    assert!(signal_is_current(2, Some(7), auth));
    assert!(signal_is_current(1, Some(7), spectral));
    assert!(signal_is_current(1, Some(SIGNAL_REVISION), auth));
}
