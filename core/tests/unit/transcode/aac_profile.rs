use super::*;
fn rank(at: usize, score: f64) -> Ranking {
    let mut grid = vec![None; LONG_LEN];
    let peak = Peak {
        key: at,
        score,
        rank: score,
    };
    grid[at] = Some([peak; 2]);
    Ranking::from(&grid)
}

#[test]
fn phase_uses_the_short_window_period_but_retries_need_an_exact_centre() {
    let a = rank(1000, 0.03);
    let b = rank(104, 0.02);
    let sig = 0.0125;
    assert!(!a.matches(&b, sig, true, false).is_empty());
    assert!(a.matches(&b, sig, false, false).is_empty());
    assert!(!a.matches(&a, sig, false, false).is_empty());
    assert!(a.matches(&rank(103, 0.03), sig, true, false).is_empty());
    assert!(rank(0, sig)
        .matches(&rank(0, sig), sig, true, false)
        .is_empty());
}

#[test]
fn zero_quantization_cells_can_locate_but_never_confirm_a_grid() {
    let mut a = rank(11, 0.005);
    a.peaks[1] = Peak {
        key: 64,
        score: 0.,
        rank: 1.,
    };
    assert!(a.matches(&a, 0.0125, true, false).is_empty());
}

#[test]
fn neighbourhood_wraps_and_an_incomplete_stencil_cannot_win() {
    let mut grid = vec![None; LONG_LEN];
    for key in around(0) {
        grid[key] = Some(
            [Peak {
                key,
                rank: 0.02,
                score: 0.02,
            }; 2],
        );
    }
    assert_eq!(Ranking::from(&grid).nearby[0].offset(), 0);
    grid[LONG_LEN - 1] = None;
    assert!(Ranking::from(&grid).nearby.is_empty());
}
