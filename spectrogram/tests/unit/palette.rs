use super::*;

#[test]
fn two_and_three_color_ramps_preserve_the_supplied_hues() {
    let two = Palette::two_tone([200, 0, 0], [0, 0, 200]);
    let three = Palette::three_tone([200, 0, 0], [0, 200, 0], [0, 0, 200]);
    two.validate().unwrap();
    three.validate().unwrap();
    assert_eq!(two.color(0.2), [200, 0, 0]);
    assert_eq!(two.color(0.5), [100, 0, 100]);
    assert_eq!(two.color(0.8), [0, 0, 200]);
    assert_eq!(three.color(0.5), [0, 200, 0]);
}

#[test]
fn legacy_palette_matches_the_former_ffmpeg_intensity_legend() {
    // Independent reference generated with the former App's filter, not our renderer.
    let bytes = include_bytes!("../fixtures/legacy-intensity.png");
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes))
        .read_info()
        .unwrap();
    let mut pixels = vec![0; decoder.output_buffer_size().unwrap()];
    let frame = decoder.next_frame(&mut pixels).unwrap();
    assert_eq!(frame.color_type, png::ColorType::Rgb);
    let palette = Palette::legacy_intensity();
    palette.validate().unwrap();
    for row in 0..512 {
        let expected = &pixels[((64 + row) * 796 + 678) * 3..][..3];
        let actual = palette.color(1.0 - row as f64 / 511.0);
        for (actual, expected) in actual.iter().zip(expected) {
            assert!(
                actual.abs_diff(*expected) <= 8,
                "legend row {row}: {actual} vs {expected}"
            );
        }
    }
}
