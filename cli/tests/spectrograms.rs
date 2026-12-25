//! Exercise the installed command's output and exit status using real audio.

use flaccompagnon_core::report;
use std::fs;
use std::path::Path;
use std::process::{Command, Output};

const TONE: &[u8] =
    include_bytes!("../../core/tests/fixtures/flac-integrity/spectrogram-24-streaminfo.flac");

fn run(dir: &Path, args: &[&str], code: i32) -> Output {
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    assert_eq!(
        result.status.code(),
        Some(code),
        "{args:?}: {}",
        String::from_utf8_lossy(&result.stderr)
    );
    result
}

fn check_png(path: &Path) -> Vec<u8> {
    let bytes = fs::read(path).unwrap();
    assert!(bytes.starts_with(b"\x89PNG\r\n\x1a\n"));
    // The standard 1200 x 627 plot includes a frame for the axes and labels.
    assert_eq!(&bytes[16..20], &1448u32.to_be_bytes());
    assert_eq!(&bytes[20..24], &903u32.to_be_bytes());
    assert_eq!(&bytes[bytes.len() - 8..bytes.len() - 4], b"IEND");
    bytes
}

#[test]
fn one_command_exports_an_image_and_desktop_json_even_on_a_cache_hit() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("Un titre.flac");
    fs::write(&source, TONE).unwrap();
    let args = ["Un titre.flac", "--png", "Vue 1.PNG", "--json=report.json"];
    run(root, &args, 0);
    let png = root.join("Vue 1.PNG");
    let first = check_png(&png);
    let report = report::read_json(&root.join("report.json")).unwrap();
    assert_eq!(report.files.len(), 1);
    assert!(report.files[0].rms_dbfs.is_some());
    assert!(report.files[0].crest_factor_db.is_some());
    fs::remove_file(&png).unwrap();
    let second = run(root, &args, 0);
    assert!(String::from_utf8_lossy(&second.stderr).contains("Reusing"));
    assert_eq!(check_png(&png), first);
    assert_eq!(fs::read(source).unwrap(), TONE);
    assert!(!root.join("spectrograms").exists());
}

#[test]
fn image_only_skips_analysis_and_named_exports_require_explicit_replacement() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("one.flac");
    let image = root.join("one.png");
    fs::write(&source, TONE).unwrap();
    let result = run(root, &["--png=one.png", "one.flac"], 0);
    assert!(result.stdout.is_empty());
    assert!(!String::from_utf8_lossy(&result.stderr).contains("Analyzing"));
    check_png(&image);
    fs::write(&image, b"preserve").unwrap();
    run(root, &["--png=one.png", "one.flac"], 1);
    assert_eq!(fs::read(&image).unwrap(), b"preserve");
    let args = ["--png=one.png", "--force", "one.flac"];
    run(root, &args, 0);
    let previous = check_png(&image);
    fs::write(source, b"malformed FLAC").unwrap();
    run(root, &args, 1);
    assert_eq!(fs::read(&image).unwrap(), previous);
}

#[test]
fn a_partial_batch_keeps_the_other_images_and_reports_failed_tracks() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("Album")).unwrap();
    fs::write(root.join("Album/good.flac"), TONE).unwrap();
    fs::write(root.join("Album/bad.flac"), b"broken").unwrap();
    run(
        root,
        &["Album", "--spectrograms", "--json-layout", "album"],
        1,
    );
    check_png(&root.join("Album/spectrograms/good.png"));
    assert!(!root.join("Album/spectrograms/bad.png").exists());
    let report = report::read_json(&root.join("Album/Album.json")).unwrap();
    assert_eq!(report.files.len(), 2);
    assert_eq!(report.files.iter().filter(|f| f.error.is_some()).count(), 1);
}

#[test]
fn batch_naming_honours_siblings_recursion_and_the_integrity_shortcut() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir(root.join("Disc 1")).unwrap();
    for path in ["Intro.flac", "Intro.wav", "Disc 1/Intro.flac"] {
        fs::write(root.join(path), TONE).unwrap();
    }
    run(root, &[".", "--spectrograms", "--no-recursive"], 0);
    check_png(&root.join("spectrograms/Intro.png"));
    check_png(&root.join("spectrograms/Intro (2).png"));
    assert!(!root.join("Disc 1/spectrograms").exists());
    fs::write(root.join("spectrograms/Intro.png"), b"keep").unwrap();
    let result = run(root, &["--spectrograms", "-a", "flac-md5", "."], 1);
    assert!(String::from_utf8_lossy(&result.stdout).contains("FLAC MD5:"));
    assert_eq!(
        fs::read(root.join("spectrograms/Intro.png")).unwrap(),
        b"keep"
    );
    check_png(&root.join("Disc 1/spectrograms/Intro.png"));
}

#[test]
fn overlapping_paths_export_each_track_once_in_the_images_and_report() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("Titre.flac");
    fs::write(&source, TONE).unwrap();
    fs::create_dir(root.join("Disc 1")).unwrap();
    run(root, &["Titre.flac", "./Titre.flac", "--spectrograms"], 0);
    let image = root.join("spectrograms/Titre.png");
    check_png(&image);
    fs::remove_file(&image).unwrap();

    let result = run(
        root,
        &[
            "Titre.flac",
            "Disc 1/../Titre.flac",
            source.to_str().unwrap(),
            ".",
            "--spectrograms",
            "--json=report.json",
        ],
        0,
    );
    assert_eq!(
        String::from_utf8_lossy(&result.stderr)
            .matches("Rendering ")
            .count(),
        1
    );
    check_png(&image);
    let report = report::read_json(&root.join("report.json")).unwrap();
    assert_eq!(report.files.len(), 1);
}

#[cfg(unix)]
#[test]
fn even_force_cannot_redirect_an_image_through_a_link() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let source = root.join("one.flac");
    fs::write(&source, TONE).unwrap();
    std::os::unix::fs::symlink(&source, root.join("out.png")).unwrap();
    run(root, &["--png=out.png", "--force", "one.flac"], 1);
    assert_eq!(fs::read(&source).unwrap(), TONE);
    let unusual = root.join("audio.png");
    fs::write(&unusual, TONE).unwrap();
    std::os::unix::fs::symlink(&unusual, root.join("linked.flac")).unwrap();
    run(root, &["--png=audio.png", "--force", "linked.flac"], 1);
    assert_eq!(fs::read(unusual).unwrap(), TONE);
}
