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
    let reusable =
        |checks| signal_is_current_with_spectrum(2, Some(6), checks, Some(96_000), Some(1200.0));
    assert!(!reusable(auth));
    assert!(reusable(spectral));
    assert!(signal_is_current(2, Some(SIGNAL_REVISION), auth));
}

#[test]
fn mono_mp3_contrast_refreshes_only_single_channel_authenticity() {
    use crate::AnalysisSelection;
    let auth = AnalysisSelection::from_names(["authenticity"]).unwrap();
    let spectral = AnalysisSelection::from_names(["spectrum"]).unwrap();
    let reusable = |channels, checks| {
        signal_is_current_with_spectrum(channels, Some(7), checks, Some(96_000), Some(1200.0))
    };
    assert!(!reusable(1, auth));
    assert!(reusable(2, auth));
    assert!(reusable(1, spectral));
    assert!(signal_is_current(1, Some(SIGNAL_REVISION), auth));
}

#[test]
fn legacy_short_or_unmeasured_spectra_cannot_mask_the_only_audible_tail() {
    for kind in ["spectrum", "authenticity"] {
        let selection = crate::AnalysisSelection::from_names([kind]).unwrap();
        let reuse = |frames, rolloff| {
            signal_is_current_with_spectrum(2, Some(8), selection, frames, rolloff)
        };
        assert!(!signal_is_current(2, Some(8), selection));
        assert!(!reuse(None, Some(1_500.0)));
        assert!(!reuse(Some(8191), Some(1_500.0)));
        assert!(!reuse(Some(12_288), None));
        assert!(reuse(Some(8192), Some(0.0)));
        assert!(signal_is_current(2, Some(SIGNAL_REVISION), selection));
    }
}

#[test]
fn refresh_previous_spectra_that_may_have_erased_an_impulse() {
    for kind in ["spectrum", "authenticity"] {
        let selection = crate::AnalysisSelection::from_names([kind]).unwrap();
        let reuse = |frames, rolloff| {
            signal_is_current_with_spectrum(2, Some(9), selection, Some(frames), rolloff)
        };
        assert!(!reuse(8192, None));
        assert!(reuse(8192, Some(20_402.0)));
        assert!(reuse(4096, Some(1_500.0)));
        assert!(signal_is_current(2, Some(SIGNAL_REVISION), selection));
    }
}
