//! The three charts of a track page: spectrogram, waveform and loudness.

use super::charts::{Charts, POINTS};
use super::format::{clock, number, step, time_step};
use super::page::{
    style, Color, Item, Page, Rect, Style, BLUE, BODY, BOTTOM, FRAME, INK, LEFT, RED, RIGHT, RULE,
    SOFT, WHITE,
};
use super::text::{Fonts, Weight};

const AXIS: f32 = 32.0;
const SMALL: Style = style(Weight::Regular, 7.0, SOFT);
const TITLE: Style = style(Weight::Bold, 9.4, INK);
/// Title above and time labels below each plot, plus the space after it.
const TITLE_HEIGHT: f32 = 15.0;
const TIME_HEIGHT: f32 = 12.0;
const GAP: f32 = 13.0;
const SMALL_PLOT: f32 = 62.0;
const MIN_LUFS: f64 = -48.0;

struct Plot<'a> {
    page: &'a mut Page,
    fonts: &'a Fonts,
    area: Rect,
    duration: f64,
}

impl Plot<'_> {
    /// A label left of the plot, kept inside its height so that it never
    /// touches the title above or the time below.
    fn level(&mut self, fraction: f64, label: &str) {
        let y = self.area.y + self.area.h * (1.0 - fraction) as f32;
        let lowest = self.area.y + self.area.h;
        let baseline = (y + 2.5).clamp(self.area.y + 5.5, lowest);
        self.page
            .text_right(self.fonts, self.area.x - 5.0, baseline, SMALL, label);
    }

    fn frame(&mut self) {
        self.page.items.push(Item::Frame(self.area, FRAME));
        let step = time_step(self.duration, 7.0);
        let y = self.area.y + self.area.h + 9.0;
        let right = self.area.x + self.area.w;
        let mut index = 0;
        while f64::from(index) * step <= self.duration * (1.0 + 1e-9) {
            let time = f64::from(index) * step;
            let label = if step < 1.0 {
                let decimals = (-step.log10().floor()).clamp(1.0, 6.0) as usize;
                format!("{} s", number(time, decimals))
            } else {
                clock(time)
            };
            let x = self.x(time);
            let width = self.fonts.width(SMALL.weight, SMALL.size, &label);
            let start = (x - width / 2.0).clamp(self.area.x, right - width);
            self.page.text(self.fonts, start, y, SMALL, &label);
            index += 1;
        }
    }

    fn x(&self, time: f64) -> f32 {
        self.area.x + self.area.w * (time / self.duration).clamp(0.0, 1.0) as f32
    }

    /// Passages below the scale leave a gap instead of a line along its floor.
    fn curve(&mut self, points: &[(f64, Option<f32>)], color: Color, width: f32) {
        let every = points.len().div_ceil(POINTS).max(1);
        for run in points.split(|&(_, lufs)| {
            lufs.is_none_or(|level| !level.is_finite() || f64::from(level) < MIN_LUFS)
        }) {
            let points: Vec<_> = run
                .iter()
                .enumerate()
                .filter(|(index, _)| index.is_multiple_of(every) || *index + 1 == run.len())
                .filter_map(|(_, &(time, lufs))| {
                    let lufs = lufs?;
                    let depth = (f64::from(lufs) / MIN_LUFS).clamp(0.0, 1.0);
                    Some((self.x(time), self.area.y + self.area.h * depth as f32))
                })
                .collect();
            if let &[(x, y)] = points.as_slice() {
                let size = width * 2.0;
                let area = self.area;
                self.page.items.push(Item::Fill(
                    Rect {
                        x: (x - size / 2.0).clamp(area.x, area.x + area.w - size),
                        y: (y - size / 2.0).clamp(area.y, area.y + area.h - size),
                        w: size,
                        h: size,
                    },
                    color,
                ));
            } else if points.len() > 1 {
                self.page.items.push(Item::Line {
                    points,
                    color,
                    width,
                    dashed: false,
                });
            }
        }
    }
}

/// Draw the charts from `top` down to the footer. The spectrogram takes
/// whatever height the tables above it left over.
pub(super) fn draw(
    page: &mut Page,
    fonts: &Fonts,
    top: f32,
    charts: &Charts,
    index: usize,
    cutoff: Option<f64>,
) {
    let fixed = 3.0 * (TITLE_HEIGHT + TIME_HEIGHT) + 2.0 * (GAP + SMALL_PLOT);
    let mut plot = Plot {
        page,
        fonts,
        area: Rect {
            x: LEFT + AXIS,
            y: top + TITLE_HEIGHT,
            w: RIGHT - LEFT - AXIS,
            h: (BOTTOM - top - fixed).clamp(60.0, 230.0),
        },
        duration: charts.duration.max(1e-6),
    };
    spectrogram(&mut plot, charts, index, cutoff);
    plot.area.y += plot.area.h + TIME_HEIGHT + GAP + TITLE_HEIGHT;
    plot.area.h = SMALL_PLOT;
    waveform(&mut plot, charts);
    plot.area.y += plot.area.h + TIME_HEIGHT + GAP + TITLE_HEIGHT;
    loudness(&mut plot, charts);
}

fn title(plot: &mut Plot<'_>, text: &str) -> f32 {
    plot.page
        .text(plot.fonts, LEFT, plot.area.y - 6.0, TITLE, text)
}

fn spectrogram(plot: &mut Plot<'_>, charts: &Charts, index: usize, cutoff: Option<f64>) {
    title(plot, "Spectrogram");
    let area = plot.area;
    plot.page.items.push(Item::Spectrogram(area, index));
    let (top, unit) = if charts.nyquist < 1e6 {
        (charts.nyquist / 1e3, "kHz")
    } else {
        (charts.nyquist / 1e6, "MHz")
    };
    let step = step(top, 5.0);
    let mut tick = 0;
    while f64::from(tick) * step <= top {
        let value = f64::from(tick) * step;
        let label = if tick == 0 {
            "0".into()
        } else {
            format!("{} {unit}", (value * 1e3).round() / 1e3)
        };
        plot.level(value / top, &label);
        tick += 1;
    }
    // A cutoff at the very top is the format's own limit, not a finding.
    if let Some(cutoff) = cutoff.filter(|hz| *hz > 0.0 && *hz < charts.nyquist * 0.99) {
        let fraction = (cutoff / charts.nyquist) as f32;
        let y = area.y + area.h * (1.0 - fraction);
        plot.page.items.push(Item::Line {
            points: vec![(area.x, y), (area.x + area.w, y)],
            color: RED,
            width: 1.0,
            dashed: true,
        });
        let label = format!("cutoff {} kHz", number(cutoff / 1e3, 1));
        let red = style(Weight::Semibold, 7.4, RED);
        let width = plot.fonts.width(red.weight, red.size, &label) + 7.0;
        // Below the line, unless that would run into the time labels.
        let box_y = if y + 16.0 < area.y + area.h {
            y + 3.5
        } else {
            y - 15.0
        };
        let label_box = Rect {
            x: area.x + area.w - width - 4.0,
            y: box_y,
            w: width,
            h: 11.5,
        };
        plot.page.items.push(Item::Fill(label_box, WHITE));
        plot.page.text(
            plot.fonts,
            label_box.x + 3.5,
            label_box.y + 8.5,
            red,
            &label,
        );
    }
    plot.frame();
}

fn waveform(plot: &mut Plot<'_>, charts: &Charts) {
    title(plot, "Waveform");
    let area = plot.area;
    let count = charts.waveform.len().saturating_sub(1).max(1) as f32;
    let at = |index: usize, sample: f32| {
        // A hairline stays visible where the track is silent.
        let y = area.y + area.h * (1.0 - sample.clamp(-1.0, 1.0)) / 2.0;
        (area.x + area.w * index as f32 / count, y)
    };
    let upper = charts.waveform.iter().enumerate();
    let lower = charts.waveform.iter().enumerate().rev();
    let outline = upper
        .map(|(i, &(_, high))| at(i, high.max(0.004)))
        .chain(lower.map(|(i, &(low, _))| at(i, low.min(-0.004))))
        .collect();
    plot.page.items.push(Item::Shape(outline, BLUE));
    for (fraction, label) in [(1.0, "+1"), (0.5, "0"), (0.0, "−1")] {
        plot.level(fraction, label);
    }
    plot.frame();
}

fn loudness(plot: &mut Plot<'_>, charts: &Charts) {
    let mut x = title(plot, "Loudness") + 12.0;
    let y = plot.area.y - 6.0;
    if charts
        .momentary
        .iter()
        .chain(&charts.short_term)
        .all(|(_, level)| level.is_none())
    {
        let note = "Too short or too quiet to measure over time";
        plot.page.text(plot.fonts, x, y, SMALL, note);
    } else {
        for (label, color) in [("Momentary, 400 ms", BLUE), ("Short-term, 3 s", INK)] {
            let key = style(Weight::Semibold, BODY * 0.9, color);
            x = plot.page.text(plot.fonts, x, y, key, label) + 12.0;
        }
    }
    let middle = plot.area.y + plot.area.h / 2.0;
    plot.page
        .rule(plot.area.x, plot.area.x + plot.area.w, middle, RULE, 0.7);
    plot.curve(&charts.momentary, BLUE, 0.7);
    plot.curve(&charts.short_term, INK, 1.1);
    for (fraction, label) in [(1.0, "0 LUFS"), (0.5, "−24"), (0.0, "−48")] {
        plot.level(fraction, label);
    }
    plot.frame();
}
