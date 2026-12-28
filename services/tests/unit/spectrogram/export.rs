use super::*;

#[test]
fn a_source_change_during_png_staging_keeps_the_previous_export() {
    let dir = tempfile::tempdir().unwrap();
    let input = dir.path().join("tone.flac");
    let output = dir.path().join("tone.png");
    std::fs::write(
        &input,
        include_bytes!(
            "../../../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac"
        ),
    )
    .unwrap();
    std::fs::write(&output, b"previous PNG").unwrap();
    let png = super::super::render_with_preview(
        &input,
        &AnalysisOptions::default(),
        &RenderOptions::default(),
        "FlacCompagnon",
        None,
        None,
        &|| false,
    )
    .unwrap();
    let polls = Cell::new(0);
    let error = PngExport {
        replace_existing: true,
        ..Default::default()
    }
    .publish(&output, png, &|| {
        polls.set(polls.get() + 1);
        if polls.get() == 2 {
            std::fs::write(&input, b"replacement").unwrap();
        }
        false
    })
    .unwrap_err();
    assert!(error.contains("audio source changed"));
    assert_eq!(std::fs::read(output).unwrap(), b"previous PNG");
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 2);
}
