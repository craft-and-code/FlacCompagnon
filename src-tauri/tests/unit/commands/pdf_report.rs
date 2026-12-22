use super::*;
use flaccompagnon_core::{analyze_file, ScanOptions};
use std::cell::Cell;

/// A valid 16-bit stereo WAV with a quiet square wave.
fn wav(path: &Path) {
    let data: Vec<u8> = (0..88_200u32)
        .flat_map(|frame| {
            let sample: i16 = if frame / 50 % 2 == 0 { 3000 } else { -3000 };
            [sample, sample].map(i16::to_le_bytes).concat()
        })
        .collect();
    let mut bytes = b"RIFF".to_vec();
    bytes.extend((36 + data.len() as u32).to_le_bytes());
    bytes.extend(b"WAVEfmt \x10\0\0\0\x01\0\x02\0");
    bytes.extend(44_100u32.to_le_bytes());
    bytes.extend(176_400u32.to_le_bytes());
    bytes.extend(b"\x04\0\x10\0data");
    bytes.extend((data.len() as u32).to_le_bytes());
    bytes.extend(data);
    std::fs::write(path, bytes).unwrap();
}

fn track(path: &Path) -> PdfTrack {
    PdfTrack {
        file: analyze_file(path, &ScanOptions::default()),
        warnings: vec!["Identical stereo channels".into()],
    }
}

#[test]
fn a_report_reports_progress_and_names_tracks_without_charts() {
    let folder = tempfile::tempdir().unwrap();
    let (kept, gone) = (
        folder.path().join("kept.wav"),
        folder.path().join("gone.wav"),
    );
    wav(&kept);
    wav(&gone);
    let tracks = [track(&kept), track(&gone)];
    std::fs::remove_file(&gone).unwrap();
    let before = std::fs::read(&kept).unwrap();
    let dest = folder.path().join("report.pdf");
    let mut seen = Vec::new();

    let summary = write_pdf(&dest, &tracks, "22 December 2026", &|| false, |progress| {
        seen.push((progress.current, progress.total, progress.file));
    })
    .unwrap();

    assert_eq!(seen, [(0, 2, "kept.wav".into()), (1, 2, "gone.wav".into())]);
    assert_eq!(summary.without_charts, ["gone.wav"]);
    assert!(!summary.cancelled && summary.tracks == 2);
    assert!(std::fs::read(&dest).unwrap().starts_with(b"%PDF-"));
    assert_eq!(std::fs::read(&kept).unwrap(), before);
}

#[test]
fn cancelling_keeps_the_previous_report() {
    let folder = tempfile::tempdir().unwrap();
    let source = folder.path().join("track.wav");
    wav(&source);
    let tracks = [track(&source)];
    let dest = folder.path().join("report.pdf");
    std::fs::write(&dest, "previous").unwrap();
    let calls = Cell::new(0);
    let cancelled = || {
        calls.set(calls.get() + 1);
        calls.get() > 1
    };
    let summary = write_pdf(&dest, &tracks, "", &cancelled, |_| {}).unwrap();
    assert!(summary.cancelled);
    assert_eq!(std::fs::read(&dest).unwrap(), b"previous");
}

#[test]
fn an_unwritable_destination_fails_before_any_measuring() {
    let folder = tempfile::tempdir().unwrap();
    let started = Cell::new(false);
    let result = write_pdf(folder.path(), &[], "", &|| false, |_| started.set(true));
    assert!(result.unwrap_err().contains("PDF report"));
    assert!(!started.get());
}

#[test]
fn a_replaced_track_keeps_its_measurements_but_does_not_get_new_charts() {
    let folder = tempfile::tempdir().unwrap();
    let source = folder.path().join("track.wav");
    wav(&source);
    let tracks = [track(&source)];
    assert!(tracks[0].file.file_crc32.is_some());

    // A replacement may have the same valid format and length.
    let mut bytes = std::fs::read(&source).unwrap();
    bytes[44] ^= 0x80;
    std::fs::write(&source, &bytes).unwrap();

    let dest = folder.path().join("report.pdf");
    let summary = write_pdf(&dest, &tracks, "", &|| false, |_| {}).unwrap();
    assert_eq!(summary.without_charts, ["track.wav"]);
    assert!(!summary.cancelled && summary.tracks == 1);
    assert!(std::fs::read(&dest).unwrap().starts_with(b"%PDF-"));
}
