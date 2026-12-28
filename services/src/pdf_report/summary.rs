//! The opening pages: totals and findings, then the table of tracks.

use super::facts::{format_name, row, Table};
use super::file_page::pair;
use super::format::{clock, number, rate, size, MISSING};
use super::page::{style, Page, BODY, BOTTOM, INK, LEFT, SOFT, TOP};
use super::text::{Fonts, Weight};
use super::track_list::{entry, header, Entry};
use super::{ReportInfo, ReportTrack};
use flaccompagnon_core::FileAnalysis;

fn counted<T: PartialEq>(values: impl Iterator<Item = T>) -> Vec<(T, usize)> {
    let mut counts: Vec<(T, usize)> = Vec::new();
    for value in values {
        match counts.iter_mut().find(|(known, _)| *known == value) {
            Some((_, count)) => *count += 1,
            None => counts.push((value, 1)),
        }
    }
    counts.sort_by_key(|(_, count)| std::cmp::Reverse(*count));
    counts
}

fn range(values: impl Iterator<Item = Option<f32>>, unit: &str) -> String {
    let (low, high) = values
        .flatten()
        .filter(|value| value.is_finite())
        .fold((f32::INFINITY, f32::NEG_INFINITY), |(low, high), value| {
            (low.min(value), high.max(value))
        });
    if low > high {
        return MISSING.into();
    }
    let (low, high) = (number(f64::from(low), 1), number(f64::from(high), 1));
    if low == high {
        format!("{low} {unit}")
    } else {
        format!("{low} to {high} {unit}")
    }
}

fn selection(files: &[&FileAnalysis]) -> Table {
    let formats = counted(files.iter().map(|file| format_name(file)));
    // A fourth format is named: "1 other" would save no room.
    let named = if formats.len() == 4 { 4 } else { 3 };
    let mut listed: Vec<_> = formats
        .iter()
        .take(named)
        .map(|(name, count)| format!("{count} {name}"))
        .collect();
    let others: usize = formats.iter().skip(named).map(|(_, count)| count).sum();
    if others > 0 {
        listed.push(format!("{others} other"));
    }
    let known = || {
        files
            .iter()
            .map(|file| file.sample_rate)
            .filter(|rate| *rate > 0)
    };
    let rates = counted(known());
    let rates = match (known().min(), known().max()) {
        (Some(low), Some(high)) if rates.len() > 2 => format!("{} to {}", rate(low), rate(high)),
        _ => rates
            .iter()
            .map(|(value, count)| format!("{count} at {}", rate(*value)))
            .collect::<Vec<_>>()
            .join(", "),
    };
    let length = files.iter().map(|file| file.duration_secs.max(0.0)).sum();
    let bytes = files
        .iter()
        .fold(0u64, |sum, file| sum.saturating_add(file.size_bytes));
    let loudness = files.iter().map(|file| file.integrated_lufs);
    let dynamics = files.iter().map(|file| file.dr_db);
    Table {
        title: "Selection",
        rows: vec![
            row("Files", files.len().to_string(), false),
            row("Total length", clock(length), false),
            row("Total size", size(bytes), false),
            row("Formats", listed.join(", "), false),
            row("Sample rates", rates, false),
            row("Loudness", range(loudness, "LUFS"), false),
            row("Dynamics", range(dynamics, "dB"), false),
        ],
    }
}

fn findings(tracks: &[ReportTrack<'_>], clean: usize) -> Table {
    let warnings = tracks.iter().flat_map(|track| track.warnings);
    let mut rows: Vec<_> = counted(warnings)
        .into_iter()
        .map(|(label, count)| row(label.clone(), count.to_string(), true))
        .collect();
    let failed = tracks.iter().filter(|t| t.analysis.error.is_some()).count();
    if failed > 0 {
        rows.push(row("Could not be analyzed", failed.to_string(), true));
    }
    rows.push(row("No warnings", clean.to_string(), false));
    Table {
        title: "Findings",
        rows,
    }
}

/// Totals, findings and the track table, on as many pages as it needs.
pub(super) fn pages(
    tracks: &[ReportTrack<'_>],
    info: &ReportInfo<'_>,
    fonts: &Fonts,
    cancelled: &dyn Fn() -> bool,
) -> Option<Vec<Page>> {
    let files: Vec<_> = tracks.iter().map(|track| track.analysis).collect();
    let clean = tracks
        .iter()
        .filter(|track| track.warnings.is_empty() && track.analysis.error.is_none())
        .count();
    let highest = files.iter().map(|file| file.sample_rate).max();
    let top_khz = f64::from(highest.unwrap_or(0).max(2)) / 2e3;

    let mut page = Page::default();
    let title = style(Weight::Bold, 24.0, INK);
    page.text(fonts, LEFT, TOP + 18.0, title, "Audio check report");
    let small = style(Weight::Regular, BODY, SOFT);
    let created = format!("Created {}", info.created);
    page.text(fonts, LEFT, TOP + 35.0, small, &created);
    let flagged = tracks.len() - clean;
    let headline = match flagged {
        0 => format!("None of the {} files raised a warning.", tracks.len()),
        1 => format!("1 of {} files needs a look.", tracks.len()),
        _ => format!("{flagged} of {} files need a look.", tracks.len()),
    };
    let headline_style = style(Weight::Semibold, 12.4, INK);
    page.text(fonts, LEFT, TOP + 60.0, headline_style, &headline);
    let y = TOP + 76.0;
    let height = pair(
        &mut page,
        fonts,
        y,
        &selection(&files),
        &findings(tracks, clean),
    );

    let entries = tracks
        .iter()
        .map(|track| (!cancelled()).then(|| Entry::new(track, fonts)))
        .collect::<Option<Vec<_>>>()?;
    // Split first: a row shows its page number, which counts these pages.
    let first = y + height + 16.0;
    let mut starts = vec![0];
    let mut bottom = first + 24.0;
    for (index, entry) in entries.iter().enumerate() {
        if bottom + entry.height() > BOTTOM {
            starts.push(index);
            bottom = TOP + 24.0;
        }
        bottom += entry.height();
    }
    let mut pages = Vec::with_capacity(starts.len());
    for (sheet, &start) in starts.iter().enumerate() {
        if cancelled() {
            return None;
        }
        let end = starts.get(sheet + 1).copied().unwrap_or(entries.len());
        let mut y = header(
            &mut page,
            fonts,
            if sheet == 0 { first } else { TOP },
            top_khz,
        );
        for index in start..end {
            let (Some(item), Some(file)) = (entries.get(index), files.get(index)) else {
                continue;
            };
            let number = starts.len() + index + 1;
            entry(&mut page, fonts, y, item, file, number, top_khz);
            y += item.height();
        }
        pages.push(std::mem::take(&mut page));
    }
    Some(pages)
}
