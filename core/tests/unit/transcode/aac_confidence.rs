use super::*;

fn measured(at: usize, score: f64) -> Profile {
    let mut grid = vec![None; LONG_LEN];
    grid[at] = Some(
        [Peak {
            key: at,
            score,
            rank: score,
        }; 2],
    );
    grid
}

#[test]
fn different_aac_centres_cannot_confirm_one_another_across_shifts() {
    let sig = AacParams::default().significance;
    let mut centres = vec![1000, 0];
    assert!(retain_supported(&mut centres, &measured(13, 0.02), 37, sig));
    assert_eq!(centres, vec![1000]);
    assert!(retain_supported(
        &mut centres,
        &measured(89, 0.02),
        -911,
        sig
    ));
    assert!(!retain_supported(
        &mut centres,
        &measured(317, 0.02),
        317,
        sig
    ));
}

#[test]
fn aac_shift_threshold_is_strict_and_a_missing_holdout_is_unverified() {
    let params = AacParams::default();
    let mut live = vec![0];
    assert!(!retain_supported(
        &mut live,
        &measured(0, params.significance),
        0,
        params.significance
    ));
    let bands = BandSet::new(44, &params).unwrap();
    let channels = vec![vec![0.25; 140 * LONG_LEN]; 2];
    let source = Source::new(&channels).unwrap();
    let s = Search {
        sweep: Sweep {
            bands: &bands,
            cancelled: &|| false,
        },
        params: &params,
        mp3: false,
        offsets: Vec::new(),
    };
    assert_eq!(s.confidence(&source, RETRY_GAIN, &[Peak::default()]), None);
}
