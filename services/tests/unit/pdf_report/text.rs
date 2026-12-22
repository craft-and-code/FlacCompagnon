use super::*;

#[test]
fn a_shortened_name_keeps_its_start_and_extension() {
    let fonts = Fonts::new().unwrap();
    let name = "01 - A very long title that cannot possibly fit on one line.flac";
    let short = fonts.shorten(Weight::Bold, 10.0, name, 150.0);
    assert!(short.starts_with("01 - A very"), "{short}");
    assert!(short.contains('…') && short.ends_with(".flac"), "{short}");
    assert!(fonts.width(Weight::Bold, 10.0, &short) <= 150.0);
    assert_eq!(fonts.shorten(Weight::Bold, 10.0, "a.wav", 150.0), "a.wav");
}

#[test]
fn wrapping_uses_every_allowed_line_before_cutting() {
    let fonts = Fonts::new().unwrap();
    let name = "word ".repeat(80);
    let lines = fonts.wrap_within(Weight::Regular, 10.0, &name, 200.0, 2);
    assert_eq!(lines.len(), 2);
    for line in &lines {
        let width = fonts.width(Weight::Regular, 10.0, line);
        assert!((140.0..=200.0).contains(&width), "{width}: {line}");
    }
    let unbroken = fonts.wrap(Weight::Regular, 10.0, &"W".repeat(100), 200.0);
    assert!(unbroken.len() > 2);
    assert_eq!(unbroken.concat().len(), 100);
}

#[test]
fn separate_accents_are_composed_and_controls_dropped() {
    assert_eq!(clean("z\u{307}o\u{301}l\tc\u{202e}\u{7}"), "żól c");
    let fonts = Fonts::new().unwrap();
    let glyphs = fonts.glyphs(Weight::Regular, "żЖΩ");
    assert!(glyphs
        .iter()
        .all(|glyph| glyph.id != 0 && glyph.advance > 0.0));
}

#[test]
fn heavier_text_is_measured_wider() {
    let fonts = Fonts::new().unwrap();
    let width = |weight| fonts.width(weight, 10.0, "Spectrogram");
    assert!(width(Weight::Regular) < width(Weight::Semibold));
    assert!(width(Weight::Semibold) < width(Weight::Bold));
}
