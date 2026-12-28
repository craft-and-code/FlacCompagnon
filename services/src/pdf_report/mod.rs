//! A printable PDF report: a summary of the chosen tracks, then one page per
//! track with its measurements in tables and its charts underneath.
//!
//! The host analyzes the tracks and owns the destination. This module only
//! measures the charts ([`measure_charts`]) and returns the document's bytes
//! ([`render`]). Pages are first laid out as plain drawing instructions, so
//! tests can check that no text overlaps without reading a PDF.

mod chart_page;
mod charts;
mod facts;
mod file_page;
mod format;
mod page;
mod summary;
mod text;
mod track_list;
mod writer;

pub use charts::{measure_charts, measure_charts_with_preview, Charts, SPECTROGRAM_SIZE};

use flaccompagnon_core::FileAnalysis;

/// One track of the report, in the order its page appears.
pub struct ReportTrack<'a> {
    /// The measurements shown in the tables.
    pub analysis: &'a FileAnalysis,
    /// Warning labels, worded by the host exactly as its own list shows them.
    pub warnings: &'a [String],
    /// Measured charts, or why they are missing.
    pub charts: Result<Charts, String>,
}

/// Text the host supplies for the whole document.
pub struct ReportInfo<'a> {
    /// Application name and version, for the footer.
    pub generator: &'a str,
    /// Creation date, already formatted.
    pub created: &'a str,
}

/// Lay out and encode the report. One track gets its page alone; several are
/// preceded by a summary whose rows link to their pages.
pub fn render(tracks: &[ReportTrack<'_>], info: &ReportInfo<'_>) -> Result<Vec<u8>, String> {
    render_cancellable(tracks, info, &|| false)?.ok_or_else(|| "PDF report cancelled.".into())
}

/// Lay out and encode the report, returning no bytes if the caller cancelled.
pub fn render_cancellable(
    tracks: &[ReportTrack<'_>],
    info: &ReportInfo<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Result<Option<Vec<u8>>, String> {
    if cancelled() {
        return Ok(None);
    }
    let fonts = text::Fonts::new()?;
    let Some(pages) = layout(tracks, info, &fonts, cancelled) else {
        return Ok(None);
    };
    writer::encode(&pages, tracks, info, cancelled)
}

fn layout(
    tracks: &[ReportTrack<'_>],
    info: &ReportInfo<'_>,
    fonts: &text::Fonts,
    cancelled: &dyn Fn() -> bool,
) -> Option<Vec<page::Page>> {
    if cancelled() {
        return None;
    }
    let mut pages = if tracks.len() > 1 {
        summary::pages(tracks, info, fonts, cancelled)?
    } else {
        Vec::new()
    };
    for (index, track) in tracks.iter().enumerate() {
        if cancelled() {
            return None;
        }
        pages.push(file_page::page(index, track, fonts));
    }
    let total = pages.len();
    for (index, page) in pages.iter_mut().enumerate() {
        if cancelled() {
            return None;
        }
        page::footer(page, info.generator, index + 1, total, fonts);
    }
    Some(pages)
}

#[cfg(test)]
#[path = "../../tests/unit/pdf_report/mod.rs"]
mod tests;
