use super::*;

/// About as many trials as a production sweep pools at one alignment.
const TRIALS: usize = 100_000;

/// A background of `n` alignments around `level` hits, varied in a fixed,
/// irregular pattern.
fn background(n: usize, level: usize) -> Vec<Tally> {
    (0..n)
        .map(|i| Tally {
            hits: level + 10 * (i * 37 % 11),
            trials: TRIALS,
        })
        .collect()
}

#[test]
fn a_high_score_shared_by_every_alignment_is_not_a_codec() {
    // Tonal lossless audio: a quarter of all trials fit, wherever one looks.
    let e = judge(&background(1024, 25_000), MIN_CONTRAST);
    assert!(e.likelihood > 0.25);
    assert!(!e.detected, "{e:?}");
}

#[test]
fn a_low_score_at_one_alignment_only_is_a_codec() {
    let mut tallies = background(1024, 800);
    tallies[289].hits = 1_500;
    let e = judge(&tallies, MIN_CONTRAST);
    assert_eq!(e.offset, 289);
    assert!(e.likelihood < 0.02);
    assert!(e.detected, "{e:?}");
}

#[test]
fn a_peak_repeated_by_a_periodic_signal_is_not_a_codec() {
    let mut tallies = background(1024, 800);
    // A 1470 Hz tone at 44.1 kHz looks the same every 30 samples.
    for tally in tallies.iter_mut().step_by(30) {
        tally.hits = 9_000;
    }
    let e = judge(&tallies, MIN_CONTRAST);
    assert!(!e.detected, "{e:?}");
}

#[test]
fn a_lone_hit_in_near_silence_is_not_a_codec() {
    let mut tallies = vec![
        Tally {
            hits: 0,
            trials: TRIALS
        };
        576
    ];
    tallies[10].hits = 1;
    let e = judge(&tallies, MIN_CONTRAST);
    assert!(e.contrast.is_finite() && !e.detected, "{e:?}");
}

#[test]
fn neighbours_of_the_peak_do_not_dilute_it_even_across_the_wrap() {
    let mut lone = background(576, 800);
    lone[0].hits = 4_000;
    let mut wide = lone.clone();
    for at in [1, 2, 574, 575] {
        wide[at].hits = 3_000;
    }
    let (lone, wide) = (judge(&lone, MIN_CONTRAST), judge(&wide, MIN_CONTRAST));
    assert!((lone.contrast - wide.contrast).abs() < 1e-9);
}

#[test]
fn too_few_alignments_or_no_trials_claim_nothing() {
    let mut few = background(12, 800);
    few[3].hits = 50_000;
    assert_eq!(judge(&few, MIN_CONTRAST).contrast, 0.0);
    for empty in [vec![], vec![Tally::default(); 1024]] {
        let e = judge(&empty, MIN_CONTRAST);
        assert_eq!((e.likelihood, e.contrast, e.detected), (0.0, 0.0, false));
    }
}

#[test]
fn a_sweep_keeps_alignment_order_across_threads_and_stops_on_request() {
    let measure = |_: &mut (), offset: usize| {
        Some(Tally {
            hits: if offset == 701 { 5_000 } else { 100 },
            trials: TRIALS,
        })
    };
    let e = sweep(1024, MIN_CONTRAST, &|| false, || (), measure).unwrap();
    assert_eq!((e.offset, e.detected), (701, true));
    assert!(sweep(1024, MIN_CONTRAST, &|| true, || (), measure).is_none());
    assert!(sweep(1024, MIN_CONTRAST, &|| false, || (), |_: &mut (), _| None).is_none());
}
