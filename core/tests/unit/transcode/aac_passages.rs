use super::*;

#[test]
fn virtual_shifts_match_explicit_padding_and_trimming_at_both_gains() {
    let samples: Vec<_> = (0..23 * LONG_LEN)
        .map(|i| ((i * 73 % 499) as f64 - 202.) / 512.)
        .collect();
    let channels = vec![
        samples.clone(),
        samples.iter().rev().map(|x| x * 0.8).collect(),
    ];
    let src = Source::new(&channels).unwrap();
    for delta in [37isize, 317, -911] {
        let explicit = channels
            .iter()
            .map(|c| {
                let mut v = vec![0.; delta.max(0) as usize];
                v.extend(c.iter().skip((-delta).max(0) as usize));
                v
            })
            .collect::<Vec<_>>();
        let literal = Source::new(&explicit).unwrap();
        for gain in [1., 0.125] {
            let mut actual = Selection::new(&src, 2, delta, gain).unwrap();
            let mut expected = Selection::new(&literal, 2, 0, gain).unwrap();
            for _ in 0..2 {
                assert_eq!(
                    actual.next().unwrap().signals,
                    expected.next().unwrap().signals
                );
            }
        }
        let (w, pad) = Shift(delta).window(0, 3 * LONG_LEN).unwrap();
        assert_eq!(&channels[0][w], &explicit[0][pad..3 * LONG_LEN]);
    }
}

#[test]
fn short_audio_cannot_confirm_itself_by_reusing_the_same_frames() {
    let ch = vec![vec![0.25; 10 * LONG_LEN]; 2];
    let src = Source::new(&ch).unwrap();
    let mut groups = Selection::new(&src, 8, 0, 1.).unwrap();
    assert!(groups.next().is_some());
    assert!(groups.next().is_none());
}
