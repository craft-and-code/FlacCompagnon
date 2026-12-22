//! One page per track: its name, its warnings, four tables, then the charts.

use super::facts::{file_table, tables, Table};
use super::page::{
    style, Item, Page, Rect, Style, BODY, BOTTOM, INK, LEFT, RED, RED_FILL, RIGHT, RULE, SOFT, TOP,
};
use super::text::{Fonts, Weight};
use super::{chart_page, ReportTrack};

const WIDTH: f32 = RIGHT - LEFT;
const COLUMN_GAP: f32 = 20.0;
const COLUMN: f32 = (WIDTH - COLUMN_GAP) / 2.0;
const ROW: f32 = 15.6;
const TABLE_TITLE: f32 = 14.5;
const PADDING: f32 = 5.0;
/// Heading, line height and lines of the track name.
const NAME: Style = style(Weight::Bold, 19.0, INK);
const NAME_LINE: f32 = 22.0;

/// Draw several short lines and return the baseline after the last one.
fn lines(
    page: &mut Page,
    fonts: &Fonts,
    y: f32,
    style: Style,
    height: f32,
    text: &[String],
) -> f32 {
    text.iter().fold(y, |y, line| {
        page.text(fonts, LEFT, y, style, line);
        y + height
    })
}

/// Draw a table and return its height.
pub(super) fn table(page: &mut Page, fonts: &Fonts, x: f32, y: f32, table: &Table) -> f32 {
    let right = x + COLUMN;
    page.text(
        fonts,
        x,
        y + 8.0,
        style(Weight::Bold, 9.4, INK),
        table.title,
    );
    let top = y + TABLE_TITLE;
    for (index, row) in table.rows.iter().enumerate() {
        let y = top + index as f32 * ROW;
        let label = style(Weight::Regular, BODY, SOFT);
        let label_end = page.text(fonts, x + PADDING, y + 10.8, label, &row.label);
        let value = style(Weight::Semibold, BODY, if row.bad { RED } else { INK });
        let space = right - PADDING - label_end - 10.0;
        let text = fonts.shorten(value.weight, value.size, &row.value, space);
        if row.bad {
            let width = fonts.width(value.weight, value.size, &text) + 2.0 * PADDING;
            let cell = Rect {
                x: right - width,
                y,
                w: width,
                h: ROW,
            };
            page.items.push(Item::Fill(cell, RED_FILL));
        }
        page.text_right(fonts, right - PADDING, y + 10.8, value, &text);
        page.rule(x, right, y + ROW, RULE, 0.6);
    }
    page.rule(x, right, top, INK, 1.0);
    TABLE_TITLE + table.rows.len() as f32 * ROW
}

/// Two tables side by side; returns the height of the taller one.
pub(super) fn pair(page: &mut Page, fonts: &Fonts, y: f32, left: &Table, right: &Table) -> f32 {
    let first = table(page, fonts, LEFT, y, left);
    first.max(table(page, fonts, LEFT + COLUMN + COLUMN_GAP, y, right))
}

/// The page of one track. `index` is its position in the report.
pub(super) fn page(index: usize, track: &ReportTrack<'_>, fonts: &Fonts) -> Page {
    let mut page = Page::default();
    let file = track.analysis;
    let name = fonts.wrap_within(NAME.weight, NAME.size, &file.file_name, WIDTH, 2);
    let y = lines(&mut page, fonts, TOP + 15.0, NAME, NAME_LINE, &name) - 5.0;

    if let Some(error) = &file.error {
        let red = style(Weight::Semibold, 10.6, RED);
        let error = format!("This file could not be analyzed: {error}");
        let error = fonts.wrap_within(red.weight, red.size, &error, WIDTH, 8);
        let y = lines(&mut page, fonts, y, red, 14.0, &error);
        table(&mut page, fonts, LEFT, y + 6.0, &file_table(file));
        return page;
    }

    let (verdict, color) = if track.warnings.is_empty() {
        ("No warnings".into(), SOFT)
    } else {
        (track.warnings.join(", "), RED)
    };
    let verdict_style = style(Weight::Semibold, 10.6, color);
    let verdict = fonts.wrap_within(verdict_style.weight, verdict_style.size, &verdict, WIDTH, 3);
    let mut y = lines(&mut page, fonts, y, verdict_style, 14.0, &verdict) + 2.0;

    let [file_facts, authenticity, loudness, stereo] = tables(file);
    y += pair(&mut page, fonts, y, &file_facts, &authenticity) + 14.0;
    y += pair(&mut page, fonts, y, &loudness, &stereo) + 17.0;
    match &track.charts {
        Ok(charts) => chart_page::draw(&mut page, fonts, y, charts, index, file.cutoff_hz),
        Err(error) => {
            let soft = style(Weight::Regular, 9.4, SOFT);
            let note = format!("The charts are missing: {error}");
            let room = ((BOTTOM - y) / 13.0) as usize;
            let note = fonts.wrap_within(soft.weight, soft.size, &note, WIDTH, room.clamp(1, 8));
            lines(&mut page, fonts, y + 8.0, soft, 13.0, &note);
        }
    }
    page
}
