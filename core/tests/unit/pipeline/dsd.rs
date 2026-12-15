use super::*;

#[test]
fn attributes_the_brick_wall_to_the_right_source_rate() {
    let cd = pcm_source_detail(dsd_format::PcmSourceCheck {
        boundary_hz: 22_050.0,
        drop_db: 51.0,
    });
    assert!(cd.contains("44.1 kHz"), "{cd}");
    assert!(cd.contains("22.05 kHz"), "{cd}");

    let dvd = pcm_source_detail(dsd_format::PcmSourceCheck {
        boundary_hz: 24_000.0,
        drop_db: 48.0,
    });
    assert!(dvd.contains("48 kHz"), "{dvd}");
}

/// Header-only checks retain their explanation without a third verdict.
#[test]
fn informational_verdicts_flag_nothing() {
    for v in [verdict(false, "header only"), verdict(false, "native")] {
        assert!(!v.upscaling);
        assert!(!v.upsampling);
        assert!(!v.transcoding);
        assert_eq!(v.summary, "Clean");
    }
}

#[test]
fn header_only_dsd_work_cannot_complete_after_cancellation() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("source.dsf");
    let reference = std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/native-dsd/tone.dsf"),
    )
    .unwrap();
    for (rate, requested) in [(11_289_600u32, "authenticity"), (2_822_400, "bit-depth")] {
        let mut bytes = reference.clone();
        bytes[56..60].copy_from_slice(&rate.to_le_bytes());
        std::fs::write(&path, bytes).unwrap();
        let (mut result, _) = super::super::record::skeleton(&path, false, &|| false);
        let cancelled = AtomicBool::new(false);
        analyze(
            &path,
            &ScanOptions::default(),
            &mut result,
            crate::AnalysisSelection::from_names([requested]).unwrap(),
            // Admit the initial snapshot, then request cancellation immediately.
            &|| cancelled.swap(true, Ordering::SeqCst),
        );
        assert!(cancelled.load(Ordering::SeqCst));
        assert!(
            result
                .error
                .as_deref()
                .is_some_and(|error| error.contains("cancelled")),
            "header-only {rate} {requested} completed with {:?}",
            result.badge
        );
        assert!(result.badge.is_none());
    }
}
