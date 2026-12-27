//! The summary's table of tracks: one linked row per file.

use super::facts::{bits, format_name};
use super::format::{measured, number, rate};
use super::page::{style, Item, Page, Rect, Style, BLUE, FRAME, INK, LEFT, RED, RIGHT, RULE, SOFT};
use super::text::{Fonts, Weight};
use super::ReportTrack;
use flaccompagnon_core::FileAnalysis;

const NAME_WIDTH: f32 = 160.0;
const BAR: f32 = LEFT + NAME_WIDTH + 10.0;
const BAR_WIDTH: f32 = 110.0;
const BODY_SIZE: f32 = 8.0;
const LINE: f32 = 10.4;
const HEAD: Style = style(Weight::Regular, 7.6, SOFT);
/// Heading lines and right edge of each number column.
const COLUMNS: [(&str, &str, f32); 6] = [
    ("Cutoff", "kHz", RIGHT - 193.0),
    ("Real", "bits", RIGHT - 152.0),
    ("", "LUFS", RIGHT - 112.0),
    ("DR", "dB", RIGHT - 74.0),
    ("Peak", "dBTP", RIGHT - 32.0),
    ("", "Page", RIGHT),
];

/// One table row, wrapped before it is placed so its height is known.
pub(super) struct Entry {
    lines: Vec<(Style, String)>,
}

impl Entry {
    pub(super) fn new(track: &ReportTrack<'_>, fonts: &Fonts) -> Self {
        let file = track.analysis;
        let mut lines = Vec::new();
        let mut add = |style: Style, text: &str, count: usize| {
            let text = fonts.wrap_within(style.weight, style.size, text, NAME_WIDTH, count);
            lines.extend(text.into_iter().map(|line| (style, line)));
        };
        add(style(Weight::Semibold, BODY_SIZE, INK), &file.file_name, 2);
        let mut details = vec![format_name(file)];
        if file.sample_rate > 0 {
            details.push(rate(file.sample_rate));
        }
        details.extend(file.declared_bits.map(|bits| format!("{bits}-bit")));
        add(style(Weight::Regular, 7.3, SOFT), &details.join(", "), 1);
        if file.detections.is_digital_silence() {
            add(
                style(Weight::Regular, 7.5, SOFT),
                &file.detections.summary,
                1,
            );
        }
        let red = style(Weight::Semibold, 7.5, RED);
        for warning in track.warnings {
            add(red, warning, 2);
        }
        if file.error.is_some() {
            add(red, "Could not be analyzed", 1);
        }
        Self { lines }
    }

    pub(super) fn height(&self) -> f32 {
        self.lines.len() as f32 * LINE + 9.0
    }
}

/// Column headings; returns where the rows start.
pub(super) fn header(page: &mut Page, fonts: &Fonts, y: f32, top_khz: f64) -> f32 {
    let last = y + 19.0;
    page.text(fonts, LEFT, last, HEAD, "File");
    page.text(fonts, BAR, y + 9.0, HEAD, "Bandwidth, up to the cutoff");
    page.text(fonts, BAR, last, HEAD, "0");
    let half = number(top_khz / 2.0, 0);
    let middle = BAR + (BAR_WIDTH - fonts.width(HEAD.weight, HEAD.size, &half)) / 2.0;
    page.text(fonts, middle, last, HEAD, &half);
    let full = format!("{} kHz", number(top_khz, 0));
    page.text_right(fonts, BAR + BAR_WIDTH, last, HEAD, &full);
    for (first, second, right) in COLUMNS {
        page.text_right(fonts, right, y + 9.0, HEAD, first);
        page.text_right(fonts, right, last, HEAD, second);
    }
    page.rule(LEFT, RIGHT, last + 5.0, INK, 1.0);
    last + 5.0
}

fn bandwidth_bar(page: &mut Page, y: f32, file: &FileAnalysis, top_khz: f64) {
    let scale = |hertz: f64| BAR_WIDTH * (hertz / 1e3 / top_khz).clamp(0.0, 1.0) as f32;
    let bar = |w: f32| Rect {
        x: BAR,
        y,
        w,
        h: 8.5,
    };
    let limit = f64::from(file.sample_rate) / 2.0;
    if let Some(cutoff) = file.cutoff_hz.filter(|hz| *hz > 0.0) {
        page.items
            .push(Item::Fill(bar(scale(cutoff.min(limit))), BLUE));
    }
    page.items.push(Item::Frame(bar(scale(limit)), FRAME));
}

/// Draw one row. `number` is the page the track is printed on.
pub(super) fn entry(
    page: &mut Page,
    fonts: &Fonts,
    y: f32,
    entry: &Entry,
    file: &FileAnalysis,
    number: usize,
    top_khz: f64,
) {
    for (index, (style, line)) in entry.lines.iter().enumerate() {
        page.text(fonts, LEFT, y + 12.0 + index as f32 * LINE, *style, line);
    }
    let baseline = y + 12.0;
    if file.error.is_none() && file.sample_rate > 0 {
        bandwidth_bar(page, baseline - 7.2, file, top_khz);
    }
    let found = &file.detections;
    let clipping = file.measured_clipping();
    let values = [
        (
            measured(file.cutoff_hz.map(|hz| hz / 1e3), 1, ""),
            found.upsampling || file.lossy_bandwidth_hint.is_some(),
        ),
        (bits(file, "/"), found.upscaling),
        (measured(file.integrated_lufs.map(f64::from), 1, ""), false),
        (measured(file.dr_db.map(f64::from), 1, ""), false),
        (
            measured(clipping.map(|c| f64::from(c.true_peak_dbtp)), 1, ""),
            clipping.is_some_and(|c| c.clipped),
        ),
        (number.to_string(), false),
    ];
    for ((value, bad), (_, _, right)) in values.iter().zip(COLUMNS) {
        let style = if *bad {
            style(Weight::Semibold, BODY_SIZE, RED)
        } else {
            style(Weight::Regular, BODY_SIZE, INK)
        };
        page.text_right(fonts, right, baseline, style, value);
    }
    let area = Rect {
        x: LEFT,
        y,
        w: RIGHT - LEFT,
        h: entry.height(),
    };
    page.items.push(Item::Link(area, number - 1));
    page.rule(LEFT, RIGHT, y + entry.height(), RULE, 0.6);
}
