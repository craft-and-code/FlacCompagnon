//! Integrity-only CLI checks, using an independent encoder as ground truth.
use std::path::Path;
use std::process::{Command, Output};

use flacenc::component::BitRepr;
use flacenc::error::Verify;

fn flac_fixture() -> Vec<u8> {
    let mut config = flacenc::config::Encoder::default();
    config.multithread = false;
    let config = config.into_verified().expect("encoder settings");
    let source = flacenc::source::MemSource::from_samples(&[123, -456].repeat(256), 2, 16, 44_100);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size)
        .expect("reference encoder");
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).expect("serialize FLAC");
    sink.as_slice().to_vec()
}

fn check(path: &Path, internal_only: bool) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"));
    command.args(["--force", "-a", "flac-md5"]).arg(path);
    if internal_only {
        command.env("PATH", "");
    }
    command.output().expect("run integrity check")
}

#[test]
fn flac_md5_only_verifies_audio_with_or_without_the_optional_native_tool() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("track.flac");
    std::fs::write(&path, flac_fixture()).expect("FLAC fixture");
    for internal_only in [false, true] {
        let result = check(&path, internal_only);
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        assert_eq!(
            String::from_utf8_lossy(&result.stdout).trim(),
            "FLAC MD5: OK"
        );
    }
    assert_eq!(
        std::fs::read_dir(dir.path())
            .expect("fixture directory")
            .count(),
        1,
        "integrity-only scans must not create partial JSON reports"
    );
}

#[test]
fn flac_md5_only_returns_failure_for_a_mismatching_signature() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("wrong-md5.flac");
    let mut bytes = flac_fixture();
    bytes[26] ^= 1;
    std::fs::write(&path, bytes).expect("altered signature");
    for internal_only in [false, true] {
        let result = check(&path, internal_only);
        assert!(!result.status.success());
        assert!(!String::from_utf8_lossy(&result.stdout).contains("MD5: OK"));
    }
}

#[test]
fn a_decodable_mismatch_names_only_the_affected_file_even_without_show_results() {
    let dir = tempfile::tempdir().unwrap();
    let good = dir.path().join("good.flac");
    let bad = dir.path().join("bad.flac");
    let mut bytes = flac_fixture();
    std::fs::write(&good, &bytes).unwrap();
    bytes[26] ^= 1;
    std::fs::write(&bad, bytes).unwrap();
    for args in [vec![], vec!["-a", "flac-md5"], vec!["--show-results"]] {
        let output = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(&args)
            .arg(&good)
            .arg(&bad)
            .output()
            .unwrap();
        let log = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(1), "{log}");
        assert!(log.contains("bad.flac: FLAC MD5 mismatch"), "{log}");
        assert!(!log.contains("good.flac: FLAC MD5 mismatch"));
        assert!(!log.contains("could not be analyzed"), "{log}");
        let text = String::from_utf8_lossy(&output.stdout);
        assert!(!text.contains("Clean — Clean"), "{text}");
        if args.is_empty() {
            assert!(text.is_empty());
        } else {
            for path in [&good, &bad] {
                assert!(text.contains(&path.display().to_string()), "{text}");
            }
        }
    }
}

#[test]
fn flac_md5_only_distinguishes_unsigned_audio_from_malformed_files() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("unsigned.flac");
    let mut bytes = flac_fixture();
    bytes[26..42].fill(0);
    std::fs::write(&path, bytes).expect("unsigned fixture");
    for internal_only in [false, true] {
        let result = check(&path, internal_only);
        assert!(result.status.success());
        assert!(String::from_utf8_lossy(&result.stdout).contains("No MD5 signature"));
    }
    std::fs::write(&path, b"not a FLAC").expect("malformed fixture");
    let result = check(&path, true);
    assert!(!result.status.success());
}

#[test]
fn a_wave_with_a_flac_extension_is_not_reported_as_a_flac_integrity_failure() {
    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("mislabelled.flac");
    let destination = dir.path().join("report.json");
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&track, spec).unwrap();
    for _ in 0..4410 {
        writer.write_sample(0i16).unwrap();
    }
    writer.finalize().unwrap();

    let result = check(&track, true);
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&result.stdout).trim(),
        "FLAC MD5: N/A"
    );

    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .arg("--json")
        .arg(&destination)
        .arg(&track)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let report = flaccompagnon_core::report::read_json(&destination).unwrap();
    let file = &report.files[0];
    assert!(file.ext_mismatch);
    assert_eq!(file.format, "WAV");
    assert!(file.error.is_none());
    assert!(file.flac_md5.is_none());
}

#[test]
fn a_retained_flac_integrity_error_fails_even_with_other_valid_measurements() {
    use flaccompagnon_core::{
        report::{read_json, write_json},
        FlacMd5Status,
    };

    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.flac");
    let destination = dir.path().join("report.json");
    std::fs::write(&track, flac_fixture()).unwrap();
    let scan = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(args)
            .arg("--json")
            .arg(&destination)
            .arg(&track)
            .output()
            .unwrap()
    };
    assert!(scan(&["--force"]).status.success());

    // A report can retain usable PCM measurements after a separate check
    // fails. Reusing the report without re-verifying MD5 must still flag it.
    let mut report = read_json(&destination).unwrap();
    assert!(report.files[0].error.is_none());
    report.files[0].flac_md5 = Some(FlacMd5Status::Error("integrity read failed".into()));
    write_json(&destination, &report).unwrap();

    let result = scan(&["--no-flac-md5"]);
    let stderr = String::from_utf8_lossy(&result.stderr);
    assert!(stderr.contains("Reusing "), "{stderr}");
    assert_eq!(result.status.code(), Some(1), "{stderr}");
    assert!(
        stderr.contains("FLAC MD5 check error: integrity read failed"),
        "{stderr}"
    );
}

#[test]
fn requesting_json_produces_a_complete_analysis_report() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("track.flac");
    let destination = dir.path().join("report.json");
    std::fs::write(&path, flac_fixture()).expect("FLAC fixture");
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .args(["--force", "--json"])
        .arg(&destination)
        .arg(&path)
        .output()
        .expect("run full analysis");
    assert!(result.status.success());
    let json = std::fs::read_to_string(destination).expect("JSON report");
    let report = flaccompagnon_core::report::parse_json(&json).expect("valid desktop report");
    let file = report.files.first().expect("analyzed file");
    assert!(
        file.file_md5.is_some(),
        "JSON must include the fingerprints"
    );
    assert!(file.file_crc32.is_some());
    assert_eq!(
        file.flac_md5,
        Some(flaccompagnon_core::FlacMd5Status::Match)
    );
}

#[test]
fn requested_combinations_only_print_the_selected_measurements() {
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("track.flac");
    std::fs::write(&path, flac_fixture()).expect("fixture");
    for (selection, lines) in [
        ("bit-depth", 1),
        ("flac-md5,bit-depth", 2),
        ("flac-md5,bit-depth,fingerprints", 3),
    ] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(["--force", "-a", selection])
            .arg(&path)
            .output()
            .expect("CLI");
        assert!(result.status.success());
        assert_eq!(
            String::from_utf8_lossy(&result.stdout).lines().count(),
            lines
        );
        assert!(!String::from_utf8_lossy(&result.stdout).contains("Authenticity:"));
    }
}

#[test]
fn partial_cache_is_reused_only_when_it_covers_the_request() {
    use flaccompagnon_core::{AnalysisSelection, ScanOptions};
    let dir = tempfile::tempdir().expect("temporary directory");
    let path = dir.path().join("track.flac");
    std::fs::write(&path, flac_fixture()).expect("fixture");
    let selection = AnalysisSelection::from_names(["bit-depth"]).expect("selection");
    let file = flaccompagnon_core::analyze_file_selected(&path, &ScanOptions::default(), selection);
    let report = flaccompagnon_core::folder_report(dir.path(), vec![file]);
    let destination = dir.path().join("partial.json");
    flaccompagnon_core::report::write_json(&destination, &report).expect("partial fixture");
    for (requested, reused) in [("bit-depth", true), ("bit-depth,flac-md5", false)] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(["-a", requested])
            .arg(&path)
            .output()
            .expect("CLI");
        assert!(result.status.success());
        let progress = String::from_utf8_lossy(&result.stderr);
        assert_eq!(progress.contains("Reusing "), reused);
        assert_eq!(progress.contains("Analyzing "), !reused);
    }
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .arg("--json")
        .arg(&destination)
        .arg(&path)
        .output()
        .expect("complete JSON scan");
    assert!(result.status.success());
    assert!(String::from_utf8_lossy(&result.stderr).contains("Analyzing "));
    let json = std::fs::read_to_string(&destination).expect("JSON");
    let complete = flaccompagnon_core::report::parse_json(&json).expect("report");
    assert!(complete.files[0].analyses_run.is_none());
    assert!(complete.files[0].file_md5.is_some());
}

#[cfg(unix)]
#[test]
fn integrity_only_uses_the_analysis_core_even_with_an_external_flac_on_path() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("track.flac");
    let original = flac_fixture();
    std::fs::write(&path, &original).unwrap();
    let bin = dir.path().join("bin");
    std::fs::create_dir(&bin).unwrap();
    let program = bin.join("flac");
    std::fs::write(&program, b"#!/bin/sh\nexit 17\n").unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o700)).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .args(["--force", "-a", "flac-md5"])
        .arg(&path)
        .env("PATH", bin)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(String::from_utf8_lossy(&output.stdout).contains("FLAC MD5: OK"));
    assert_eq!(std::fs::read(path).unwrap(), original);
}

#[test]
fn ogg_and_32_bit_flac_integrity_is_verified_in_partial_cli_analyses() {
    let fixtures =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/tests/fixtures/flac-integrity");
    for name in ["playback-ogg-flac.oga", "playback32-stereo.flac"] {
        for selection in ["flac-md5", "flac-md5,bit-depth"] {
            let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
                .args(["--force", "-a", selection])
                .arg(fixtures.join(name))
                .env("PATH", "")
                .output()
                .unwrap();
            let output = String::from_utf8_lossy(&result.stdout);
            assert!(
                result.status.success(),
                "{name}: {}",
                String::from_utf8_lossy(&result.stderr)
            );
            assert!(
                output.contains("FLAC MD5: OK"),
                "{name} {selection}: {output}"
            );
        }
    }
}

#[test]
fn full_scan_verifies_ogg_flac_previously_saved_without_md5_verification() {
    use flaccompagnon_core::{report::read_json, FlacMd5Status};

    let dir = tempfile::tempdir().unwrap();
    let track = dir.path().join("track.oga");
    let report = dir.path().join("album.json");
    std::fs::copy(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../core/tests/fixtures/flac-integrity/playback-ogg-flac.oga"),
        &track,
    )
    .unwrap();
    let scan = |extra: &[&str]| {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(extra)
            .arg("--json")
            .arg(&report)
            .arg(&track)
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        result
    };

    scan(&["--no-flac-md5"]);
    assert_eq!(
        read_json(&report).unwrap().files[0].flac_md5,
        Some(FlacMd5Status::Present)
    );
    scan(&[]);
    assert_eq!(
        read_json(&report).unwrap().files[0].flac_md5,
        Some(FlacMd5Status::Match)
    );
    assert!(String::from_utf8_lossy(&scan(&[]).stderr).contains("Reusing "));
}

#[test]
fn native_32_bit_and_ogg_flac_can_inspect_signatures_without_claiming_verification() {
    let fixtures =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/tests/fixtures/flac-integrity");
    for name in ["playback-ogg-flac.oga", "playback32-stereo.flac"] {
        let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
            .args(["--force", "--no-flac-md5", "-a", "flac-md5"])
            .arg(fixtures.join(name))
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let text = String::from_utf8_lossy(&result.stdout);
        assert!(text.contains("unverified"), "{name}: {text}");
        assert!(!text.contains("MD5: OK"));
    }
}
