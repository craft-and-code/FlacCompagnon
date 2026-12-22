use super::*;

#[test]
fn silence_is_white_and_loud_levels_are_dark() {
    let palette = palette();
    assert_eq!(palette.color(0.0), [255, 255, 255]);
    let light = |position| {
        palette
            .color(position)
            .iter()
            .map(|&c| u32::from(c))
            .sum::<u32>()
    };
    for step in 0..100 {
        let position = f64::from(step) / 100.0;
        assert!(light(position) >= light(position + 0.01), "{position}");
    }
}

#[test]
fn joining_slices_keeps_the_extremes() {
    let mut samples = vec![(-0.1, 0.1); POINTS * 2];
    samples[1] = (-0.9, 0.8);
    let joined = slices(samples);
    assert_eq!(joined.len(), POINTS);
    assert_eq!(joined[0], (-0.9, 0.8));
}

#[test]
fn a_missing_file_is_an_error() {
    let missing = measure_charts(Path::new("/no/such/file.flac"), None, || None, &|| false);
    assert!(missing.is_err());
}
