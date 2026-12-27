//! Import through the real CLI and re-import its applicable desktop report.
use std::path::Path;
use std::process::Command;
#[test]
fn additional_formats_produce_reimportable_reports_without_external_tools() {
    let directory = tempfile::tempdir().unwrap();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/tests/fixtures/native-extra");
    for name in ["track.wv", "tone-sv8.mpc", "speex-wb.spx", "ramp.ape"] {
        std::fs::copy(root.join(name), directory.path().join(name)).unwrap();
    }
    let output = directory.path().join("report.json");
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .args(["--force", "--json"])
        .arg(&output)
        .arg(directory.path())
        .env("PATH", "")
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
    let report =
        flaccompagnon_core::report::parse_json(&std::fs::read_to_string(output).unwrap()).unwrap();
    assert_eq!(report.files.len(), 3);
    assert!(report.files.iter().all(|file| !file.path.ends_with(".spx")));
    for file in report.files {
        assert!(file.error.is_none(), "{file:?}");
        let coverage = file.analyses_run.as_ref().unwrap();
        assert!(coverage.iter().any(|a| a == "loudness"));
        let integer = file.format != "Musepack";
        for check in ["authenticity", "bit-depth"] {
            assert_eq!(coverage.iter().any(|a| a == check), integer);
        }
        assert_eq!(file.real_bit_depth, integer.then_some(16));
        assert!(file.flac_md5.is_none() && file.badge.is_none());
        if file.format == "APE" {
            assert!(file.lattice_score.is_some());
        }
        let roundtrip = Path::new(&file.path);
        assert!(roundtrip.is_file());
    }
}

#[test]
fn hybrid_wavpack_reuses_current_results_and_keeps_the_unavailable_check_explanation() {
    let directory = tempfile::tempdir().unwrap();
    let source = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../core/tests/fixtures/native-extra/hybrid-lossy.wv");
    let path = directory.path().join("hybrid-lossy.wv");
    let report = directory.path().join("report.json");
    std::fs::copy(source, &path).unwrap();
    let scan = || {
        let mut command = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"));
        command.arg(&path);
        command
    };
    let complete = scan()
        .args(["--show-results", "--json"])
        .arg(&report)
        .output()
        .unwrap();
    let cached = scan().args(["-a", "authenticity"]).output().unwrap();
    for (result, reused) in [(complete, false), (cached, true)] {
        let progress = String::from_utf8_lossy(&result.stderr);
        assert!(result.status.success(), "{progress}");
        assert_eq!(progress.contains("Reusing"), reused, "{progress}");
        assert!(String::from_utf8_lossy(&result.stdout).contains("unavailable"));
    }
}

#[test]
fn dst_and_sacd_cli_reports_need_no_external_decoder() {
    let directory = tempfile::tempdir().unwrap();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/tests/fixtures/native-disc");
    for name in ["stereo64.dff", "dst-stereo.iso"] {
        std::fs::copy(root.join(name), directory.path().join(name)).unwrap();
    }
    let output = directory.path().join("report.json");
    let result = Command::new(env!("CARGO_BIN_EXE_flaccompagnon"))
        .args(["--force", "--json"])
        .arg(&output)
        .arg(directory.path())
        .env("PATH", "")
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let report =
        flaccompagnon_core::report::parse_json(&std::fs::read_to_string(output).unwrap()).unwrap();
    assert_eq!(report.files.len(), 2);
    for file in report.files {
        assert!(file.error.is_none(), "{:?}", file.error);
        assert!(file.cutoff_hz.is_some());
        assert!(file.decoder_is_current());
        assert!(file.flac_md5.is_none());
    }
}
