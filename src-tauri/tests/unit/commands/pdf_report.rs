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

    let updates = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let output = updates.clone();
    let preview = Channel::new(move |message| {
        output.lock().unwrap().push(message);
        Ok(())
    });
    let summary = write_pdf(
        &dest,
        &tracks,
        "22 December 2026",
        &preview,
        &|| false,
        |progress| {
            seen.push((progress.current, progress.total, progress.file));
        },
    )
    .unwrap();

    assert_eq!(
        seen,
        [
            (0, 2, "kept.wav".into()),
            (1, 2, "gone.wav".into()),
            (2, 2, String::new())
        ]
    );
    use tauri::ipc::InvokeResponseBody::{Json, Raw};
    let updates = updates.lock().unwrap();
    assert!(matches!(updates.first(), Some(Json(s)) if s.contains("kept.wav")));
    assert!(matches!(updates.last(), Some(Json(s)) if s.contains("gone.wav")));
    let bytes: usize = updates
        .iter()
        .filter_map(|m| match m {
            Raw(data) => Some(data.len() - 4),
            _ => None,
        })
        .sum();
    let (width, height) = pdf_report::SPECTROGRAM_SIZE;
    assert_eq!(bytes, (width * height) as usize * 4);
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
    let summary = write_pdf(
        &dest,
        &tracks,
        "",
        &Channel::new(|_| Ok(())),
        &cancelled,
        |_| {},
    )
    .unwrap();
    assert!(summary.cancelled);
    assert_eq!(std::fs::read(&dest).unwrap(), b"previous");
}

#[test]
fn an_unwritable_destination_fails_before_any_measuring() {
    let folder = tempfile::tempdir().unwrap();
    let started = Cell::new(false);
    let result = write_pdf(
        folder.path(),
        &[],
        "",
        &Channel::new(|_| Ok(())),
        &|| false,
        |_| started.set(true),
    );
    assert!(result.unwrap_err().contains("PDF report"));
    assert!(!started.get());
}

#[test]
fn a_replaced_track_keeps_its_measurements_without_preview_or_charts() {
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
    let updates = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let output = updates.clone();
    let preview = Channel::new(move |message| {
        output.lock().unwrap().push(message);
        Ok(())
    });
    let summary = write_pdf(&dest, &tracks, "", &preview, &|| false, |_| {}).unwrap();
    let updates = updates.lock().unwrap();
    use tauri::ipc::InvokeResponseBody::Json;
    assert!(
        matches!(updates.as_slice(), [Json(start), Json(unavailable)]
        if start.contains("track.wav") && unavailable.contains("\"unavailable\":true"))
    );
    assert_eq!(summary.without_charts, ["track.wav"]);
    assert!(!summary.cancelled && summary.tracks == 1);
    assert!(std::fs::read(&dest).unwrap().starts_with(b"%PDF-"));
}

#[test]
fn a_late_chart_failure_clears_the_completed_preview() {
    use tauri::ipc::InvokeResponseBody::{Json, Raw};

    let folder = tempfile::tempdir().unwrap();
    let source = folder.path().join("track.wav");
    wav(&source);
    let tracks = [track(&source)];
    let moved_source = source.clone();
    let updates = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let output = updates.clone();
    let (width, height) = pdf_report::SPECTROGRAM_SIZE;
    let preview = Channel::new(move |message| {
        if let Raw(bytes) = &message {
            let first = u32::from_le_bytes(bytes[..4].try_into().unwrap());
            let columns = (bytes.len() - 4) / 4 / height as usize;
            if first as usize + columns == width as usize {
                // The spectrum is complete. Make the subsequent loudness read fail.
                std::fs::rename(&moved_source, moved_source.with_extension("moved")).unwrap();
            }
        }
        output.lock().unwrap().push(message);
        Ok(())
    });
    let dest = folder.path().join("report.pdf");
    let summary = write_pdf(&dest, &tracks, "", &preview, &|| false, |_| {}).unwrap();
    assert_eq!(summary.without_charts, ["track.wav"]);
    let updates = updates.lock().unwrap();
    assert!(updates.iter().any(|message| matches!(message, Raw(_))));
    assert!(
        matches!(updates.last(), Some(Json(status)) if status.contains("\"unavailable\":true"))
    );
    assert!(std::fs::read(&dest).unwrap().starts_with(b"%PDF-"));
}
