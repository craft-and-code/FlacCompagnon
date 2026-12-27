use super::*;

#[test]
fn contrast_excludes_wrapped_neighbours_and_uses_the_noise_floor() {
    let score = |fraction| Score {
        fraction,
        trials: 9_900,
    };
    let mut grid = vec![score(0.01); 80];
    for i in [1, 2, 78, 79] {
        grid[i] = score(0.90);
    }
    grid[0] = score(0.02);
    // The remaining background is flat. The nominal binomial floor is
    // sqrt(0.01 * 0.99 / 9900) = 0.001, so the contrast is exactly 10.
    assert!((measure(&grid, 0).unwrap() - 10.0).abs() < 1e-12);
    assert!(!is_weak(&grid, 0));

    grid[0] = score(0.016);
    assert!(is_weak(&grid, 0));
}

#[test]
fn unavailable_contrast_keeps_the_existing_finding() {
    let score = Score {
        fraction: 0.03,
        trials: 9_900,
    };
    assert!(!is_weak(&[score; 68], 0));
    assert!(!is_weak(&[score; 80], 80));
    let mut grid = [score; 80];
    grid[0].trials = 0;
    assert!(!is_weak(&grid, 0));
}
