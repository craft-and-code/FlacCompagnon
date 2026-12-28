use super::page::{Item, Page, BOTTOM, FOOTER, LEFT, RIGHT, WIDTH};
use super::text::Fonts;
use super::*;
use flaccompagnon_core::{analyze_file, FlacMd5Status, ScanOptions};
use std::sync::OnceLock;

const INFO: ReportInfo<'static> = ReportInfo {
    generator: "FlacCompagnon 10.20.30",
    created: "22 December 2026",
};

/// A quiet stereo tone, analyzed and measured like any chosen track.
fn track() -> (FileAnalysis, Charts) {
    static TRACK: OnceLock<(FileAnalysis, Charts)> = OnceLock::new();
    TRACK.get_or_init(measure).clone()
}

fn measure() -> (FileAnalysis, Charts) {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("tone.wav");
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&path, spec).unwrap();
    for frame in 0..4 * 44_100u32 {
        let phase = f64::from(frame) * 1000.0 / 44_100.0 * std::f64::consts::TAU;
        let sample = (phase.sin() * 8000.0) as i16;
        writer.write_sample(sample).unwrap();
        writer.write_sample(sample / 2).unwrap();
    }
    writer.finalize().unwrap();
    let analysis = analyze_file(&path, &ScanOptions::default());
    let charts = measure_charts(&path, analysis.file_crc32.as_deref(), || None, &|| false).unwrap();
    (analysis, charts)
}

/// Every text on a page with the box its letters fill.
fn boxes(page: &Page, fonts: &Fonts) -> Vec<(String, [f32; 4])> {
    page.items
        .iter()
        .filter_map(|item| match item {
            Item::Text { x, y, style, text } if !text.is_empty() => {
                let width = fonts.width(style.weight, style.size, text);
                let area = [*x, y - 0.74 * style.size, x + width, y + 0.2 * style.size];
                Some((text.clone(), area))
            }
            _ => None,
        })
        .collect()
}

/// No text may touch another one, leave the margins or reach the footer.
fn assert_readable(pages: &[Page], fonts: &Fonts) {
    for (number, page) in pages.iter().enumerate() {
        let texts = boxes(page, fonts);
        for (index, (text, [left, top, right, bottom])) in texts.iter().enumerate() {
            assert!(
                *left >= LEFT - 0.1 && *right <= RIGHT + 0.1 && *top > 0.0,
                "page {number}: '{text}' leaves the margins"
            );
            let is_footer = index + 2 >= texts.len();
            assert!(
                is_footer || *bottom <= FOOTER - 8.0,
                "page {number}: '{text}' runs into the footer"
            );
            for (other, area) in texts.iter().skip(index + 1) {
                let apart =
                    *right <= area[0] || area[2] <= *left || *bottom <= area[1] || area[3] <= *top;
                assert!(apart, "page {number}: '{text}' overlaps '{other}'");
            }
        }
        for item in &page.items {
            if let Item::Spectrogram(area, _) | Item::Frame(area, _) = item {
                assert!(area.x + area.w <= WIDTH && area.y + area.h <= BOTTOM + 0.1);
            }
        }
    }
}

/// Every value as wide as it can plausibly get.
fn widest(file: &mut FileAnalysis) {
    file.format = "Matroska".into();
    file.codec = Some("ADPCM (Microsoft)".into());
    file.ext_mismatch = true;
    file.sample_rate = 11_289_600;
    file.declared_bits = Some(32);
    file.real_bit_depth = Some(24);
    file.duration_secs = 359_999.0;
    file.bitrate_kbps = Some(1_234_567);
    file.size_bytes = 123_456_789_012;
    file.integrated_lufs = Some(-100.4);
    file.dr_db = Some(112.3);
    file.cutoff_hz = Some(5_644_800.0);
    file.clipping.true_peak_dbtp = -101.6;
    file.clipping.clipped = true;
    file.clipping.clipped_samples = u64::MAX;
    file.detections.upscaling = true;
    file.detections.upsampling = true;
    file.detections.transcoding = true;
    file.flac_md5 = Some(FlacMd5Status::Error("unreadable".into()));
}

fn all_warnings() -> Vec<String> {
    [
        "FLAC MD5 could not be verified",
        "File extension mismatch",
        "Lower effective bit depth",
        "Possible upsampling",
        "Possible AAC or MP3 source",
        "Unusually narrow bandwidth for this bitrate",
        "Identical stereo channels",
        "Clipping",
        "Possible click",
        "Possible dropout",
    ]
    .map(String::from)
    .into()
}

const NAMES: [&str; 5] = [
    "a.wav",
    "07 - Orkiestra Symfoniczna Filharmonii Narodowej - Symfonia nr 3 op. 36 Symfonia pieśni żałosnych, część II (2024 Remaster, Hi-Res Edition, bonus track).flac",
    "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW.flac",
    "Zażółć gęślą jaźń – Συμφωνία – Симфония.flac",
    "\u{202e}calf.\n\tname\u{7}.flac",
];

#[test]
fn nothing_overlaps_on_ordinary_or_extreme_pages() {
    let fonts = Fonts::new().unwrap();
    let (analysis, charts) = track();
    let warnings = all_warnings();
    for count in [1, 10, 11, 30] {
        let files: Vec<_> = (0..count)
            .map(|index| {
                let mut file = analysis.clone();
                file.file_name = NAMES[index % NAMES.len()].into();
                if index % 2 == 1 {
                    widest(&mut file);
                }
                file
            })
            .collect();
        for warned in [0, 1, warnings.len()] {
            let tracks: Vec<_> = files
                .iter()
                .map(|analysis| ReportTrack {
                    analysis,
                    warnings: &warnings[..warned],
                    charts: Ok(charts.clone()),
                })
                .collect();
            let pages = layout(&tracks, &INFO, &fonts, &|| false).unwrap();
            assert_readable(&pages, &fonts);
        }
    }
}

#[test]
fn a_cutoff_label_stays_clear_of_the_axes_at_any_height() {
    let fonts = Fonts::new().unwrap();
    let (mut analysis, charts) = track();
    for cutoff in (1..=88).map(|step| f64::from(step) * 250.0) {
        analysis.cutoff_hz = Some(cutoff);
        let track = ReportTrack {
            analysis: &analysis,
            warnings: &[],
            charts: Ok(charts.clone()),
        };
        assert_readable(&layout(&[track], &INFO, &fonts, &|| false).unwrap(), &fonts);
    }
}

#[test]
fn axes_stay_readable_for_any_length_and_sample_rate() {
    let fonts = Fonts::new().unwrap();
    let (analysis, mut charts) = track();
    for duration in [
        0.0004, 0.03, 0.9, 1.0, 7.0, 59.9, 181.0, 3599.0, 86_400.0, 4e6,
    ] {
        for nyquist in [4e3, 16e3, 22_050.0, 24e3, 48e3, 192e3, 5_644_800.0] {
            charts.duration = duration;
            charts.nyquist = nyquist;
            let track = ReportTrack {
                analysis: &analysis,
                warnings: &[],
                charts: Ok(charts.clone()),
            };
            assert_readable(&layout(&[track], &INFO, &fonts, &|| false).unwrap(), &fonts);
        }
    }
}

#[test]
fn failures_keep_the_page_and_say_why() {
    let fonts = Fonts::new().unwrap();
    let (analysis, _) = track();
    let mut failed = analysis.clone();
    failed.error = Some("decode error: ".to_string() + &"unexpected end of stream ".repeat(60));
    let warnings = all_warnings();
    let tracks = [
        ReportTrack {
            analysis: &failed,
            warnings: &[],
            charts: Err(String::new()),
        },
        ReportTrack {
            analysis: &analysis,
            warnings: &warnings,
            charts: Err("No such file or directory ".repeat(40)),
        },
    ];
    let pages = layout(&tracks, &INFO, &fonts, &|| false).unwrap();
    assert_readable(&pages, &fonts);
    let text = |page: &Page| {
        let texts = boxes(page, &fonts);
        texts.into_iter().map(|t| t.0).collect::<Vec<_>>().join(" ")
    };
    assert!(text(&pages[0]).contains("2 of 2 files need a look."));
    assert!(text(&pages[1]).contains("This file could not be analyzed: decode error"));
    assert!(text(&pages[2]).contains("The charts are missing: No such file"));
}

#[test]
fn one_track_has_no_summary_and_rows_link_to_their_pages() {
    let fonts = Fonts::new().unwrap();
    let (analysis, charts) = track();
    let tracks = |count: usize| -> Vec<_> {
        (0..count)
            .map(|_| ReportTrack {
                analysis: &analysis,
                warnings: &[],
                charts: Ok(charts.clone()),
            })
            .collect()
    };
    assert_eq!(
        layout(&tracks(1), &INFO, &fonts, &|| false).unwrap().len(),
        1
    );

    let pages = layout(&tracks(60), &INFO, &fonts, &|| false).unwrap();
    let targets: Vec<_> = pages
        .iter()
        .flat_map(|page| &page.items)
        .filter_map(|item| match item {
            Item::Link(_, page) => Some(*page),
            _ => None,
        })
        .collect();
    let summary = pages.len() - 60;
    assert!(summary > 1);
    assert_eq!(targets, (summary..summary + 60).collect::<Vec<_>>());
}

#[test]
fn the_pdf_loudness_line_does_not_connect_across_silence() {
    let fonts = Fonts::new().unwrap();
    let (_, mut charts) = track();
    charts.duration = 4.0;
    charts.momentary = vec![
        (0.5, Some(-15.0)),
        (1.0, Some(-16.0)),
        (1.5, None),
        (2.0, Some(-14.0)),
        (2.5, None),
        (3.0, Some(-17.0)),
        (3.5, Some(-18.0)),
    ];
    charts.short_term.clear();
    let mut page = Page::default();
    chart_page::draw(&mut page, &fonts, 200.0, &charts, 0, None);
    let lengths: Vec<_> = page
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Line { points, color, .. } if *color == super::page::BLUE => Some(points.len()),
            _ => None,
        })
        .collect();
    assert_eq!(lengths, [2, 2]);
    let markers = page
        .items
        .iter()
        .filter(|item| {
            matches!(item,
                Item::Fill(_, color) if *color == super::page::BLUE
            )
        })
        .count();
    assert_eq!(
        markers, 1,
        "keep an isolated measurement without connecting it across silence"
    );
}

#[test]
fn cancelling_after_the_first_page_stops_pdf_encoding() {
    let fonts = Fonts::new().unwrap();
    let (analysis, charts) = track();
    let tracks: Vec<_> = (0..3)
        .map(|_| ReportTrack {
            analysis: &analysis,
            warnings: &[],
            charts: Ok(charts.clone()),
        })
        .collect();
    let pages = layout(&tracks, &INFO, &fonts, &|| false).unwrap();
    let polls = std::cell::Cell::new(0);
    let bytes = writer::encode(&pages, &tracks, &INFO, &|| {
        polls.set(polls.get() + 1);
        polls.get() > 2
    })
    .unwrap();
    assert!(bytes.is_none());
    assert_eq!(polls.get(), 3);
}

#[test]
fn the_document_is_a_compact_pdf() {
    let (analysis, charts) = track();
    let track = || ReportTrack {
        analysis: &analysis,
        warnings: &[],
        charts: Ok(charts.clone()),
    };
    let bytes = render(&[track(), track()], &INFO).unwrap();
    assert!(bytes.starts_with(b"%PDF-"));
    assert!(bytes.trim_ascii_end().ends_with(b"%%EOF"));
    assert!(bytes.len() < 3_000_000, "{} bytes", bytes.len());
}
