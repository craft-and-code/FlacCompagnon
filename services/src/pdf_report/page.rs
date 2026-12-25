//! A page as a list of drawing instructions, in points from the top left.

use super::text::{clean, Fonts, Weight};

pub(super) type Color = [u8; 3];

pub(super) const WIDTH: f32 = 595.28;
pub(super) const HEIGHT: f32 = 841.89;
pub(super) const LEFT: f32 = 43.0;
pub(super) const RIGHT: f32 = WIDTH - LEFT;
pub(super) const TOP: f32 = 36.0;
/// Baseline of the footer, and the lowest point page content may reach.
pub(super) const FOOTER: f32 = HEIGHT - 27.0;
pub(super) const BOTTOM: f32 = FOOTER - 18.0;

pub(super) const INK: Color = [16, 24, 43];
pub(super) const SOFT: Color = [77, 89, 112];
pub(super) const RULE: Color = [211, 217, 228];
pub(super) const FRAME: Color = [138, 154, 184];
pub(super) const BLUE: Color = [36, 86, 196];
pub(super) const RED: Color = [168, 50, 27];
pub(super) const RED_FILL: Color = [251, 233, 228];
pub(super) const WHITE: Color = [255, 255, 255];

/// Size of table and label text.
pub(super) const BODY: f32 = 8.3;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Rect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Style {
    pub weight: Weight,
    pub size: f32,
    pub color: Color,
}

pub(super) const fn style(weight: Weight, size: f32, color: Color) -> Style {
    Style {
        weight,
        size,
        color,
    }
}

#[derive(Debug)]
pub(super) enum Item {
    /// `x` is the left edge and `y` the baseline.
    Text {
        x: f32,
        y: f32,
        style: Style,
        text: String,
    },
    Fill(Rect, Color),
    Frame(Rect, Color),
    Line {
        points: Vec<(f32, f32)>,
        color: Color,
        width: f32,
        dashed: bool,
    },
    Shape(Vec<(f32, f32)>, Color),
    /// The spectrogram of the track with this index.
    Spectrogram(Rect, usize),
    /// A clickable area leading to a page, counted from zero.
    Link(Rect, usize),
}

#[derive(Debug, Default)]
pub(super) struct Page {
    pub items: Vec<Item>,
}

impl Page {
    /// Draw text starting at `x` and return where it ends.
    pub(super) fn text(&mut self, fonts: &Fonts, x: f32, y: f32, style: Style, text: &str) -> f32 {
        let text = clean(text);
        let width = fonts.width(style.weight, style.size, &text);
        self.items.push(Item::Text { x, y, style, text });
        x + width
    }

    /// Draw text ending at `right`.
    pub(super) fn text_right(
        &mut self,
        fonts: &Fonts,
        right: f32,
        y: f32,
        style: Style,
        text: &str,
    ) {
        let width = fonts.width(style.weight, style.size, &clean(text));
        self.text(fonts, right - width, y, style, text);
    }

    pub(super) fn rule(&mut self, x: f32, right: f32, y: f32, color: Color, width: f32) {
        self.items.push(Item::Line {
            points: vec![(x, y), (right, y)],
            color,
            width,
            dashed: false,
        });
    }
}

pub(super) fn footer(page: &mut Page, generator: &str, number: usize, total: usize, fonts: &Fonts) {
    let small = style(Weight::Regular, 7.1, SOFT);
    let note = format!(
        "{generator}. Measurements describe the audio; they do not prove where a file came from."
    );
    page.text(fonts, LEFT, FOOTER, small, &note);
    page.text_right(fonts, RIGHT, FOOTER, small, &format!("{number} of {total}"));
}
