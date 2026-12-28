use super::*;
use crate::analysis::detections::Detections;
use crate::FlacMd5Status;
use crate::{ClippingInfo, FileAnalysis};

fn sample_file() -> FileAnalysis {
    FileAnalysis {
        album_loudness: None,
        decoder_provenance: None,
        analyses_run: None,
        path: "/music/a.flac".into(),
        file_name: "a.flac".into(),
        format: "FLAC".into(),
        codec: None,
        ext_mismatch: false,
        sample_rate: 44_100,
        channels: 2,
        declared_bits: Some(16),
        duration_secs: 183.4,
        size_bytes: 32_345_678,
        bitrate_kbps: Some(1412),
        lossy_bandwidth_checked: false,
        lossy_bandwidth_hint: None,
        band_edge: None,
        bitrate_estimate: Some(crate::analysis::bitrate_estimate::BitrateEstimate {
            kbps: 1412,
            basis: crate::analysis::bitrate_estimate::EstimateBasis::Untested,
            lowpass_hz: None,
        }),
        modified_unix: Some(1_700_000_000),
        modified_subsec_nanos: None,
        detections: Detections {
            upscaling: false,
            upsampling: false,
            transcoding: false,
            transcode_signatures: None,
            lossy: false,
            detail: "Clean.".into(),
            summary: "Clean".into(),
        },
        signal_revision: Some(crate::provenance::SIGNAL_REVISION),
        cutoff_hz: Some(21000.0),
        cutoff_ratio: Some(0.95),
        spectral_rolloff_85_hz: Some(2_500.0),
        real_bit_depth: Some(16),
        bit_depth_evidence: None,
        bit_depth_revision: None,
        lattice_score: None,
        fake_stereo: Some(false),
        phase_correlation: Some(0.8),
        phase_inverted: Some(false),
        stereo_balance: None,
        samples_per_channel: Some(34_259_071),
        stereo_side_mid: Some(crate::analysis::stereo::StereoSideMid::SideOnly),
        stereo_mid_side_energy: Some(crate::analysis::stereo::StereoMidSideEnergy {
            mid: 0.0,
            side: 1e-20,
        }),
        high_frequency_stereo: None,
        dc_offset: None,
        local_phase: None,
        badge: None,
        clipping: ClippingInfo {
            clipped_samples: 0,
            clip_events: 0,
            peak: 0.9,
            peak_dbfs: -0.9,
            true_peak: 0.92,
            true_peak_dbtp: -0.7,
            clipped: false,
        },
        rms_dbfs: Some(-16.25),
        pcm_range: Some(crate::types::PcmRange {
            min: -0.5,
            max: 0.75,
        }),
        crest_factor_db: Some(15.35),
        noise_floor: Some(crate::analysis::noise_floor::NoiseFloor {
            window_secs: 0.5,
            complete_windows: 100,
            eligible_windows: 96,
            quiet_percentile_dbfs: Some(-63.25),
            median_dbfs: Some(-18.0),
            estimate_dbfs: Some(-63.25),
        }),
        dr_db: Some(12.3),
        integrated_lufs: Some(-23.0),
        loudness_peaks: None,
        loudness_range_lu: Some(10.0),
        discontinuities: None,
        flac_md5: Some(FlacMd5Status::Match),
        file_md5: Some("0123456789abcdef0123456789abcdef".into()),
        file_crc32: Some("0a1b2c3d".into()),
        error: None,
    }
}

#[test]
fn repeated_identical_report_rows_are_read_once_in_their_original_order() {
    let first = sample_file();
    let mut second = sample_file();
    second.path = "/music/b.flac".into();
    second.file_name = "b.flac".into();
    let report = FolderReport {
        root: "/music".into(),
        files: vec![first.clone(), second, first],
        has_flac: true,
    };

    let parsed = parse_json(&build_json(&report).unwrap()).unwrap();

    assert_eq!(
        parsed
            .files
            .iter()
            .map(|file| file.path.as_str())
            .collect::<Vec<_>>(),
        ["/music/a.flac", "/music/b.flac"]
    );
}

#[test]
fn a_report_with_conflicting_rows_for_one_path_is_refused() {
    let first = sample_file();
    let mut other = first.clone();
    other.integrated_lufs = Some(-16.0);
    let report = FolderReport {
        root: "/music".into(),
        files: vec![first, other],
        has_flac: true,
    };

    let error = parse_json(&build_json(&report).unwrap()).unwrap_err();

    assert!(error.contains("conflicting analysis rows"), "{error}");
    assert!(error.contains("/music/a.flac"), "{error}");
}

#[test]
fn discontinuity_counts_and_locations_survive_json_and_csv() {
    use crate::analysis::discontinuities::{
        DiscontinuityAnalysis, DiscontinuityEvent, EventSummary,
    };
    let mut file = sample_file();
    file.discontinuities = Some(DiscontinuityAnalysis {
        clicks: EventSummary {
            count: 35,
            events: vec![DiscontinuityEvent {
                channel: 2,
                start_secs: 1.25,
                duration_secs: 0.0001,
            }],
        },
        dropouts: EventSummary::default(),
    });
    let report = FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    };
    let json = build_json(&report).unwrap();
    let read = parse_json(&json).unwrap();
    assert_eq!(
        read.files[0].discontinuities,
        report.files[0].discontinuities
    );
    let csv = build_csv(&report);
    let lines: Vec<_> = csv.lines().collect();
    let header: Vec<_> = lines[0].split(',').collect();
    let row: Vec<_> = lines[1].split(',').collect();
    assert_eq!(header.len(), row.len());
    for (name, expected) in [
        ("suspected_clicks", "35"),
        ("suspected_dropouts", "0"),
        ("click_locations", "ch2@1.250000s/0.000100s"),
        ("dropout_locations", ""),
    ] {
        assert_eq!(
            row[header.iter().position(|&value| value == name).unwrap()],
            expected
        );
    }
    let mut old: serde_json::Value = serde_json::from_str(&json).unwrap();
    old["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("discontinuities");
    let old = parse_json(&serde_json::to_string(&old).unwrap()).unwrap();
    assert_eq!(old.files[0].discontinuities, None);
    let old_csv = build_csv(&old);
    let old_row: Vec<_> = old_csv.lines().nth(1).unwrap().split(',').collect();
    assert_eq!(
        old_row[header
            .iter()
            .position(|&v| v == "suspected_clicks")
            .unwrap()],
        ""
    );
}

#[test]
fn json_ignores_invisible_floating_point_rounding_noise() {
    let mut first = sample_file();
    let mut second = sample_file();
    first.duration_secs = 126.26666666666668;
    second.duration_secs = 126.26666666666667;
    let first = FolderReport {
        root: "/music".into(),
        files: vec![first],
        has_flac: true,
    };
    let second = FolderReport {
        root: "/music".into(),
        files: vec![second],
        has_flac: true,
    };

    assert_eq!(build_json(&first).unwrap(), build_json(&second).unwrap());
    let saved = parse_json(&build_json(&first).unwrap()).unwrap();
    assert_eq!(saved.files[0].duration_secs, 126.266666667);
}

#[test]
fn json_stabilizes_the_bandwidth_hint_cutoff() {
    let mut file = sample_file();
    file.codec = Some("MP3".into());
    file.lossy_bandwidth_hint = Some(crate::analysis::lossy::BandwidthHint {
        audio_bitrate_kbps: 320,
        cutoff_hz: 15_500.123_456_789_1,
    });
    let mut report = crate::folder_report(std::path::Path::new("/music"), vec![file]);
    let first = build_json(&report).unwrap();
    report.files[0]
        .lossy_bandwidth_hint
        .as_mut()
        .unwrap()
        .cutoff_hz = 15_500.123_456_789_2;
    assert_eq!(first, build_json(&report).unwrap());
    assert_eq!(
        parse_json(&first).unwrap().files[0]
            .lossy_bandwidth_hint
            .as_ref()
            .unwrap()
            .cutoff_hz,
        15_500.123_456_789,
    );
}

#[test]
fn balance_exports_preserve_direction_and_silence_without_infinite_numbers() {
    use crate::analysis::stereo::StereoBalance;
    for (balance, db, silent) in [
        (
            Some(StereoBalance::Measured {
                right_minus_left_db: -6.0206,
            }),
            "-6.02",
            "",
        ),
        (
            Some(StereoBalance::Measured {
                right_minus_left_db: 6.0206,
            }),
            "6.02",
            "",
        ),
        (Some(StereoBalance::LeftSilent), "", "left"),
        (Some(StereoBalance::RightSilent), "", "right"),
        (None, "", ""),
    ] {
        let mut file = sample_file();
        file.stereo_balance = balance;
        let report = FolderReport {
            root: "/music".into(),
            files: vec![file],
            has_flac: true,
        };
        let csv = build_csv(&report);
        let lines: Vec<_> = csv.lines().collect();
        let header: Vec<_> = lines[0].split(',').collect();
        let row: Vec<_> = lines[1].split(',').collect();
        assert_eq!(header.len(), row.len());
        for (column, expected) in [
            ("balance_right_minus_left_db", db),
            ("balance_silent_channel", silent),
        ] {
            let index = header.iter().position(|&name| name == column).unwrap();
            assert_eq!(row[index], expected);
        }
        let json = build_json(&report).unwrap();
        let read = parse_json(&json).unwrap();
        assert_eq!(read.files[0].stereo_balance, balance);
    }
}

#[test]
fn older_json_without_balance_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let mut json: serde_json::Value = serde_json::from_str(&build_json(&report).unwrap()).unwrap();
    json["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("stereo_balance");
    let read = parse_json(&serde_json::to_string(&json).unwrap()).unwrap();
    assert_eq!(read.files[0].stereo_balance, None);
}

#[test]
fn high_frequency_stereo_round_trips_and_exports_its_numeric_evidence() {
    use crate::analysis::intensity_stereo::HighFrequencyStereo;
    let mut file = sample_file();
    file.high_frequency_stereo = Some(HighFrequencyStereo {
        side_to_mid_db: -31.25,
        reference_side_to_mid_db: -4.0,
        narrowed_block_fraction: 0.8,
        narrowed: true,
    });
    let report = FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    };
    let json = build_json(&report).unwrap();
    assert_eq!(
        parse_json(&json).unwrap().files[0].high_frequency_stereo,
        report.files[0].high_frequency_stereo
    );
    let csv = build_csv(&report);
    let mut lines = csv.lines();
    let header: Vec<_> = lines.next().unwrap().split(',').collect();
    let row: Vec<_> = lines.next().unwrap().split(',').collect();
    for (column, value) in [
        ("hf_side_to_mid_db", "-31.25"),
        ("hf_reference_side_to_mid_db", "-4.00"),
        ("hf_narrowed_block_fraction", "0.800"),
        ("hf_stereo_narrowed", "true"),
    ] {
        let at = header.iter().position(|&name| name == column).unwrap();
        assert_eq!(row[at], value);
    }
}

#[test]
fn older_json_without_high_frequency_stereo_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let mut json: serde_json::Value = serde_json::from_str(&build_json(&report).unwrap()).unwrap();
    json["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("high_frequency_stereo");
    assert_eq!(
        parse_json(&serde_json::to_string(&json).unwrap())
            .unwrap()
            .files[0]
            .high_frequency_stereo,
        None
    );
}

#[test]
fn csv_has_header_and_row() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let csv = build_csv(&report);
    let lines: Vec<&str> = csv.lines().collect();
    assert_eq!(lines.len(), 2);
    assert!(lines[0].starts_with("file,format"));
    assert!(lines[0].contains(",md5,"));
    // `modified_unix` used to be the last column and this asserted on the
    // end of the header; the fingerprints now follow it, and which columns
    // sit at the end has its own test. Here it only has to be present.
    assert!(lines[0].contains(",modified_unix,"));
    assert!(lines[1].contains("a.flac"));
    assert!(lines[1].contains("ok"));
    // The size is exported as a raw byte count, not a formatted string,
    // so a spreadsheet can sum and sort it.
    assert!(lines[0].contains(",size_bytes,"));
    assert!(lines[1].contains(",32345678,"));
    // Header and row must stay in lockstep — an easy thing to break when
    // adding a column to one and forgetting the other.
    assert_eq!(
        lines[0].split(',').count(),
        lines[1].split(',').count(),
        "CSV header and row column counts must match"
    );
}

#[test]
fn dc_offset_exports_normalized_signed_means_and_loads_older_reports() {
    use crate::analysis::dc_offset::DcOffset;
    let mut file = sample_file();
    file.dc_offset = Some(DcOffset {
        channel_means: vec![0.125, -0.25, 0.0],
        max_abs: 0.25,
    });
    file.channels = 3;
    let report = FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    };
    let json = build_json(&report).unwrap();
    assert_eq!(
        parse_json(&json).unwrap().files[0].dc_offset,
        report.files[0].dc_offset
    );
    let csv = build_csv(&report);
    let header: Vec<_> = csv.lines().next().unwrap().split(',').collect();
    let row: Vec<_> = csv.lines().nth(1).unwrap().split(',').collect();
    assert_eq!(header.len(), row.len());
    for (column, value) in [
        ("dc_offset_max_abs", "0.25"),
        ("dc_offset_channel_means", "0.125;-0.25;0"),
    ] {
        assert_eq!(
            row[header.iter().position(|&key| key == column).unwrap()],
            value
        );
    }
    let mut old: serde_json::Value = serde_json::from_str(&json).unwrap();
    old["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("dc_offset");
    let restored = parse_json(&serde_json::to_string(&old).unwrap()).unwrap();
    assert!(restored.files[0].dc_offset.is_none());
    let old_csv = build_csv(&restored);
    let old_row: Vec<_> = old_csv.lines().nth(1).unwrap().split(',').collect();
    for column in ["dc_offset_max_abs", "dc_offset_channel_means"] {
        assert_eq!(
            old_row[header.iter().position(|&key| key == column).unwrap()],
            ""
        );
    }
}

#[test]
fn csv_exports_phase_measurements_in_their_own_columns() {
    let mut file = sample_file();
    file.phase_correlation = Some(-1.0);
    file.phase_inverted = Some(true);
    let csv = build_csv(&FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    });
    let mut lines = csv.lines();
    let header: Vec<_> = lines.next().expect("header").split(',').collect();
    let row: Vec<_> = lines.next().expect("file row").split(',').collect();
    for (column, expected) in [("phase_correlation", "-1.000"), ("phase_inverted", "true")] {
        let at = header
            .iter()
            .position(|&name| name == column)
            .expect("phase column");
        assert_eq!(row[at], expected);
    }
}

#[test]
fn csv_exports_integrated_loudness_without_a_unit_suffix() {
    let csv = build_csv(&FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    });
    let mut lines = csv.lines();
    let header: Vec<_> = lines.next().expect("header").split(',').collect();
    let row: Vec<_> = lines.next().expect("file row").split(',').collect();
    let at = header
        .iter()
        .position(|&name| name == "integrated_lufs")
        .expect("LUFS column");
    assert_eq!(row[at], "-23.0");
    let at = header
        .iter()
        .position(|&name| name == "loudness_range_lu")
        .expect("LRA column");
    assert_eq!(row[at], "10.0");
}

#[test]
fn csv_keeps_estimated_depth_distinct_from_occupied_bits() {
    use crate::analysis::bitdepth::{BitDepthEvidence, BitDepthMethod};
    let mut file = sample_file();
    file.declared_bits = Some(24);
    file.real_bit_depth = Some(16);
    file.bit_depth_evidence = Some(BitDepthEvidence {
        stored_bits: 24,
        method: BitDepthMethod::NarrowGrid,
    });
    let csv = build_csv(&FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    });
    let mut lines = csv.lines();
    let header: Vec<_> = lines.next().expect("header").split(',').collect();
    let row: Vec<_> = lines.next().expect("file row").split(',').collect();
    for (column, expected) in [
        ("real_bit_depth", "16"),
        ("stored_bits", "24"),
        ("bit_depth_method", "NarrowGrid"),
    ] {
        let at = header
            .iter()
            .position(|&name| name == column)
            .expect("evidence column");
        assert_eq!(row[at], expected);
    }
}

/// The JSON is the archival format, so it must carry every field
/// regardless of what the table was showing. Written as an explicit list
/// rather than a count, so adding a field to `FileAnalysis` without
/// thinking about the report is a failing test rather than a silent gap.
#[test]
fn the_json_carries_every_analysis_field() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let json = build_json(&report).expect("serialize");
    for key in [
        "path",
        "file_name",
        "format",
        "codec",
        "ext_mismatch",
        "sample_rate",
        "channels",
        "declared_bits",
        "duration_secs",
        "samples_per_channel",
        "size_bytes",
        "bitrate_kbps",
        "modified_unix",
        "detections",
        "cutoff_hz",
        "cutoff_ratio",
        "spectral_rolloff_85_hz",
        "real_bit_depth",
        "lattice_score",
        "fake_stereo",
        "phase_correlation",
        "phase_inverted",
        "stereo_balance",
        "stereo_side_mid",
        "stereo_mid_side_energy",
        "high_frequency_stereo",
        "dc_offset",
        "local_phase",
        "badge",
        "clipping",
        "dr_db",
        "rms_dbfs",
        "pcm_range",
        "noise_floor",
        "crest_factor_db",
        "signal_revision",
        "integrated_lufs",
        "loudness_peaks",
        "loudness_range_lu",
        "discontinuities",
        "flac_md5",
        "file_md5",
        "file_crc32",
        "error",
    ] {
        assert!(
            json.contains(&format!("\"{key}\"")),
            "the JSON report is missing `{key}`"
        );
    }
    // And the nested detection detail, which is the part a CSV cell folds
    // away and the JSON must not.
    assert!(json.contains("\"upscaling\""));
    assert!(json.contains("\"transcoding\""));
    assert!(json.contains("\"detail\""));
}

#[test]
fn older_json_without_phase_fields_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let mut json: serde_json::Value = serde_json::from_str(&build_json(&report).unwrap()).unwrap();
    let file = json["report"]["files"][0].as_object_mut().unwrap();
    file.remove("phase_correlation");
    file.remove("phase_inverted");
    let old = serde_json::to_string(&json).unwrap();
    let read = parse_json(&old).unwrap();
    assert!(read.files[0].phase_correlation.is_none());
    assert!(read.files[0].phase_inverted.is_none());
}

#[test]
fn older_json_without_integrated_lufs_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let mut json: serde_json::Value = serde_json::from_str(&build_json(&report).unwrap()).unwrap();
    json["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("integrated_lufs");
    let read = parse_json(&serde_json::to_string(&json).unwrap()).unwrap();
    assert_eq!(read.files[0].integrated_lufs, None);
}

#[test]
fn older_json_without_loudness_range_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let mut json: serde_json::Value = serde_json::from_str(&build_json(&report).unwrap()).unwrap();
    json["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("loudness_range_lu");
    let read = parse_json(&serde_json::to_string(&json).unwrap()).unwrap();
    assert_eq!(read.files[0].loudness_range_lu, None);
}

/// Files come out in the order they went in — the table's display order,
/// not any sort the backend might have applied while scanning.
#[test]
fn the_json_keeps_the_given_file_order() {
    let mut a = sample_file();
    a.file_name = "zzz.flac".into();
    a.path = "/music/zzz.flac".into();
    let mut b = sample_file();
    b.file_name = "aaa.flac".into();
    b.path = "/music/aaa.flac".into();
    let report = FolderReport {
        root: "/music".into(),
        files: vec![a, b],
        has_flac: true,
    };
    let json = build_json(&report).expect("serialize");
    let first = json.find("zzz.flac").expect("first file");
    let second = json.find("aaa.flac").expect("second file");
    assert!(first < second, "the report reordered the files");
}

#[test]
fn the_file_fingerprints_stay_between_rolloff_and_album_loudness() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let csv = build_csv(&report);
    let lines: Vec<&str> = csv.lines().collect();
    let cols: Vec<&str> = lines[0].trim_end().split(',').collect();
    let row: Vec<&str> = lines[1].trim_end().split(',').collect();
    let rolloff = cols
        .iter()
        .position(|&col| col == "spectral_rolloff_85_hz")
        .unwrap();
    assert_eq!(
        &cols[rolloff + 1..rolloff + 4],
        &["file_md5", "file_crc32", "album_integrated_lufs"]
    );
    assert_eq!(row[rolloff + 1], "0123456789abcdef0123456789abcdef");
    assert_eq!(row[rolloff + 2], "0a1b2c3d");
    assert_eq!(row[rolloff + 3], "");
    // The FLAC signature column is still its own thing, further left.
    let md5_at = cols.iter().position(|c| *c == "md5").expect("md5 column");
    assert!(md5_at < rolloff);
    assert_eq!(row[md5_at], "ok");
}

/// The three detections are one family and must read as one family.
///
/// `transcoding` briefly shipped as `yes`/`no` while its two siblings
/// were `true`/`false` — defensible on its own terms (a spreadsheet
/// coerces and localises `TRUE`), indefensible next to them, and worse
/// still for anything consuming the CSV alongside the JSON report, where
/// all three are JSON booleans. Whichever spelling wins, it wins for all
/// three at once.
#[test]
fn the_three_detection_columns_share_one_spelling() {
    let mut f = sample_file();
    f.detections.upscaling = true;
    f.detections.upsampling = false;
    f.detections.transcoding = true;
    let report = FolderReport {
        root: "/music".into(),
        files: vec![f],
        has_flac: true,
    };
    let csv = build_csv(&report);
    let lines: Vec<&str> = csv.lines().collect();
    let cols: Vec<&str> = lines[0].split(',').collect();
    let row: Vec<&str> = lines[1].split(',').collect();
    let at = |name: &str| {
        let i = cols.iter().position(|c| *c == name).expect(name);
        row[i]
    };
    assert_eq!(at("upscaling"), "true");
    assert_eq!(at("upsampling"), "false");
    assert_eq!(at("transcoding"), "true");
}

#[test]
fn csv_places_codec_after_format_and_bitrate_before_sample_rate() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let csv = build_csv(&report);
    let header: Vec<&str> = csv
        .lines()
        .next()
        .expect("header line")
        .split(',')
        .collect();
    assert_eq!(header.get(1), Some(&"format"));
    assert_eq!(header.get(2), Some(&"codec"));
    let bitrate_idx = header
        .iter()
        .position(|&h| h == "bitrate_kbps")
        .expect("bitrate_kbps");
    let rate_idx = header
        .iter()
        .position(|&h| h == "sample_rate")
        .expect("sample_rate");
    assert_eq!(
        bitrate_idx + 1,
        rate_idx,
        "bitrate_kbps must sit right before sample_rate"
    );
}

#[test]
fn json_round_trips_the_full_report() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let json = build_json(&report).expect("serializes");
    assert!(json.contains("flaccompagnon-report"));
    let parsed = parse_json(&json).expect("parses back");
    assert_eq!(parsed.root, report.root);
    assert_eq!(parsed.files.len(), 1);
    assert_eq!(parsed.files[0].file_name, "a.flac");
    assert_eq!(parsed.files[0].dr_db, Some(12.3));
    assert_eq!(parsed.files[0].integrated_lufs, Some(-23.0));
    assert_eq!(parsed.files[0].loudness_range_lu, Some(10.0));
    assert_eq!(parsed.files[0].clipping.true_peak_dbtp, -0.7);
    assert_eq!(parsed.files[0].flac_md5, Some(FlacMd5Status::Match));
    assert_eq!(parsed.files[0].size_bytes, 32_345_678);
}

#[test]
fn legacy_silence_is_upgraded_only_with_explicit_evidence() {
    let mut file = sample_file();
    file.real_bit_depth = Some(1);
    file.detections = Detections::from_findings(true, false, false, String::new());
    let mut silent = file.clone();
    silent.path = "/music/silent.flac".into();
    silent.detections.detail = "Upscaling: digital silence in 16-bit PCM (all samples are zero; reported as 1 bit by convention)".into();
    let report = FolderReport {
        root: "/music".into(),
        files: vec![file, silent],
        has_flac: true,
    };
    let loaded = parse_json(&build_json(&report).expect("save")).expect("reload");
    assert!(loaded.files[0].detections.upscaling);
    assert_eq!(loaded.files[0].real_bit_depth, Some(1));
    assert_eq!(loaded.files[1].detections.summary, "Digital silence");
    assert!(!loaded.files[1].detections.upscaling);
    assert_eq!(loaded.files[1].real_bit_depth, None);
    assert_eq!(loaded.files[1].cutoff_hz, None);
    assert_eq!(loaded.files[1].cutoff_ratio, None);
}

#[test]
fn reopening_header_only_dsd_and_silent_spectrum_reports_preserves_unknown_results() {
    let mut dsd = sample_file();
    dsd.format = "DSD64".into();
    dsd.badge = Some("DSD64 (unverified)".into());
    let mut silence = sample_file();
    silence.path = "/music/silence.flac".into();
    silence.analyses_run = Some(vec!["spectrum".into()]);
    silence.detections = Detections::not_analyzed();
    silence.signal_revision = Some(10);
    silence.cutoff_hz = Some(0.0);
    silence.cutoff_ratio = Some(0.0);
    silence.spectral_rolloff_85_hz = None;
    let mut measured_dc = silence.clone();
    measured_dc.path = "/music/dc.flac".into();
    measured_dc.spectral_rolloff_85_hz = Some(0.0);
    let report = FolderReport {
        root: "/music".into(),
        files: vec![dsd, silence, measured_dc],
        has_flac: true,
    };
    let loaded = parse_json(&build_json(&report).unwrap()).unwrap();
    assert_eq!(loaded.files[0].detections.summary, "Not analyzed");
    assert!(loaded.files[0].is_dsd_header_only());
    assert_eq!(loaded.files[1].cutoff_hz, None);
    assert_eq!(loaded.files[1].cutoff_ratio, None);
    assert_eq!(loaded.files[2].cutoff_hz, Some(0.0));
    assert_eq!(loaded.files[2].spectral_rolloff_85_hz, Some(0.0));
}

#[test]
fn unsupported_report_status_requires_reanalysis() {
    let mut file = sample_file();
    file.detections.summary = "Retired status".into();
    let report = FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: true,
    };
    let error = parse_json(&build_json(&report).expect("save fixture"))
        .expect_err("obsolete results must not be reintroduced");
    assert!(error.contains("Reanalyze"));
}

/// A report exported before `size_bytes` existed must still load — the
/// field is `serde(default)` precisely so an older `.json` dropped onto
/// the window doesn't fail to parse.
#[test]
fn json_without_size_bytes_still_loads() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let json = build_json(&report).expect("serializes");
    // Strip the field the way an older export simply wouldn't have it.
    let mut doc: serde_json::Value = serde_json::from_str(&json).unwrap();
    doc["report"]["files"][0]
        .as_object_mut()
        .unwrap()
        .remove("size_bytes");
    let older = serde_json::to_string(&doc).unwrap();

    let parsed = parse_json(&older).expect("older reports must still parse");
    assert_eq!(parsed.files[0].size_bytes, 0);
    assert_eq!(parsed.files[0].file_name, "a.flac");
}

#[test]
fn json_rejects_unrelated_files() {
    // Not FlacCompagnon's shape at all — fails to deserialize.
    let err = parse_json(r#"{"hello": "world"}"#).unwrap_err();
    assert!(err.contains("doesn't look like"));

    // Right shape, wrong marker — deserializes fine, rejected on the check.
    let err2 = parse_json(
            r#"{"format": "something-else", "version": 1, "report": {"root": "", "files": [], "has_flac": false}}"#,
        )
        .unwrap_err();
    assert!(err2.contains("wasn't exported by FlacCompagnon"));
}

#[test]
fn old_decoder_rows_stay_readable_while_current_rows_keep_their_provenance() {
    let mut file = sample_file();
    file.format = "WavPack".into();
    file.codec = Some("WavPack".into());
    file.declared_bits = None;
    let mut report = FolderReport {
        root: "/music".into(),
        files: vec![file],
        has_flac: false,
    };
    let old = build_json(&report).unwrap();
    assert!(!old.contains("decoder_provenance"));
    let restored = parse_json(&old).unwrap();
    assert_eq!(restored.files[0].integrated_lufs, Some(-23.));
    assert!(!restored.files[0].decoder_is_current());
    assert_eq!(build_json(&restored).unwrap(), old);
    report.files[0].decoder_provenance = Some(crate::provenance::DECODER_PROVENANCE.into());
    let current = build_json(&report).unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&current).unwrap()["version"],
        1
    );
    assert!(parse_json(&current).unwrap().files[0].decoder_is_current());
}

#[test]
fn reloading_a_legacy_lossy_row_retires_its_old_transcoding_verdict() {
    let mut file = sample_file();
    file.codec = Some("MP3".into());
    file.detections.transcoding = true;
    file.detections.summary = "Flagged".into();
    file.lattice_score = Some(0.9);
    let json = build_json(&crate::folder_report(
        std::path::Path::new("/album"),
        vec![file],
    ))
    .unwrap();
    let restored = parse_json(&json).unwrap();
    let file = &restored.files[0];
    assert_eq!(file.detections.display_status(), "Lossy");
    assert!(!file.detections.transcoding);
    assert_eq!(file.lattice_score, None);
    assert_eq!(file.detections.summary, "Not analyzed");
}

#[test]
fn whole_track_levels_round_trip_and_old_reports_keep_empty_cells() {
    let report = FolderReport {
        root: "/music".into(),
        files: vec![sample_file()],
        has_flac: true,
    };
    let json = build_json(&report).unwrap();
    let mut previous: serde_json::Value = serde_json::from_str(&json).unwrap();
    let file = previous["report"]["files"][0].as_object_mut().unwrap();
    for key in [
        "signal_revision",
        "rms_dbfs",
        "crest_factor_db",
        "spectral_rolloff_85_hz",
        "samples_per_channel",
        "pcm_range",
        "stereo_side_mid",
        "stereo_mid_side_energy",
        "noise_floor",
    ] {
        file.remove(key);
    }
    for (doc, expected) in [(json, Some((-16.25, 15.35))), (previous.to_string(), None)] {
        let parsed = parse_json(&doc).unwrap();
        let file = &parsed.files[0];
        assert_eq!(file.rms_dbfs.zip(file.crest_factor_db), expected);
        assert_eq!(file.spectral_rolloff_85_hz, expected.map(|_| 2_500.0));
        assert_eq!(file.samples_per_channel, expected.map(|_| 34_259_071));
        assert_eq!(file.noise_floor, expected.and(report.files[0].noise_floor));
        assert_eq!(
            file.stereo_mid_side_energy,
            expected.and(report.files[0].stereo_mid_side_energy)
        );
        assert_eq!(
            file.pcm_range,
            expected.map(|_| crate::types::PcmRange {
                min: -0.5,
                max: 0.75
            })
        );
        assert_eq!(
            file.stereo_side_mid,
            expected.map(|_| crate::analysis::stereo::StereoSideMid::SideOnly)
        );
        let csv = build_csv(&parsed);
        let mut lines = csv.lines();
        let header: Vec<_> = lines.next().unwrap().split(',').collect();
        let row: Vec<_> = lines.next().unwrap().split(',').collect();
        for (name, value) in [
            ("rms_dbfs", "-16.25"),
            ("crest_factor_db", "15.35"),
            ("spectral_rolloff_85_hz", "2500.00"),
            ("samples_per_channel", "34259071"),
            ("pcm_min", "-0.5"),
            ("pcm_max", "0.75"),
            ("raw_pcm_peak", "0.75"),
            ("stereo_side_mid_state", "side_only"),
            ("stereo_mid_energy", "0"),
            ("stereo_side_energy", "0.00000000000000000001"),
            ("noise_floor_dbfs", "-63.25"),
        ] {
            let at = header.iter().position(|&s| s == name).unwrap();
            assert_eq!(row[at], if expected.is_some() { value } else { "" });
        }
    }
}

#[test]
fn csv_keeps_a_fixed_measurement_suffix_and_distinguishes_zero_from_missing() {
    use crate::analysis::stereo::StereoSideMid;
    use crate::types::PcmRange;
    let mut measured = sample_file();
    measured.pcm_range = Some(PcmRange {
        min: -1.25,
        max: 0.75,
    });
    measured.stereo_side_mid = Some(StereoSideMid::Measured {
        side_to_mid_db: 0.0,
    });

    let mut identical = measured.clone();
    identical.stereo_side_mid = Some(StereoSideMid::MidOnly);
    identical.noise_floor.as_mut().unwrap().estimate_dbfs = None;
    let mut silent = measured.clone();
    silent.pcm_range = Some(PcmRange { min: 0.0, max: 0.0 });
    silent.stereo_side_mid = None;
    silent.stereo_mid_side_energy.as_mut().unwrap().side = 0.0;
    let mut mono = measured.clone();
    mono.channels = 1;
    let mut skipped = measured.clone();
    skipped.analyses_run = Some(vec!["dynamics".into()]);
    let mut invalid = measured.clone();
    invalid.pcm_range = Some(PcmRange {
        min: f32::NAN,
        max: 0.5,
    });
    invalid.stereo_side_mid = Some(StereoSideMid::Measured {
        side_to_mid_db: f32::INFINITY,
    });
    invalid.stereo_mid_side_energy.as_mut().unwrap().side = f64::INFINITY;
    invalid.noise_floor.as_mut().unwrap().estimate_dbfs = Some(f32::NAN);
    let mut failed = measured.clone();
    failed.error = Some("Decode failed".into());

    let report = FolderReport {
        root: "/music".into(),
        files: vec![measured, identical, silent, mono, skipped, invalid, failed],
        has_flac: true,
    };
    let csv = build_csv(&report);
    let mut lines = csv.lines();
    let header = lines.next().unwrap();
    let columns: Vec<_> = header.split(',').collect();
    let suffix = [
        "samples_per_channel",
        "pcm_min",
        "pcm_max",
        "raw_pcm_peak",
        "stereo_side_to_mid_db",
        "stereo_side_mid_state",
        "stereo_mid_energy",
        "stereo_side_energy",
        "noise_floor_dbfs",
        "est_bitrate_kbps",
        "est_bitrate_basis",
        "transcode_signatures",
        "aac_confidence",
        "analysis_error",
    ];
    let start = columns.len() - suffix.len();
    assert_eq!(&columns[start..], suffix);
    let rows: Vec<_> = lines
        .map(|line| line.split(',').collect::<Vec<_>>())
        .collect();
    assert!(rows.iter().all(|row| row.len() == columns.len()));
    assert_eq!(
        &rows[0][start + 1..start + 6],
        &["-1.25", "0.75", "1.25", "0.00", "measured"]
    );
    assert_eq!(&rows[1][start + 4..start + 6], &["", "mid_only"]);
    assert_eq!(rows[1][start + 8], "");
    assert_eq!(
        &rows[2][start + 1..start + 8],
        &["0", "0", "0", "", "", "0", "0"]
    );
    assert_eq!(&rows[3][start + 4..start + 8], &[""; 4]);
    assert_eq!(&rows[0][start + 9..], &["1412", "untested", "", "", ""]);
    assert_eq!(&rows[4][start + 1..], &[""; 13]);
    assert_eq!(&rows[5][start + 1..start + 6], &[""; 5]);
    assert_eq!(&rows[5][start + 7..start + 9], &[""; 2]);
    assert_eq!(&rows[6][start..start + 13], &[""; 13]);
    assert_eq!(rows[6][start + 13], "Decode failed");
    assert_eq!(
        build_csv(&FolderReport {
            files: vec![],
            ..report
        })
        .lines()
        .next()
        .unwrap(),
        header
    );
}

#[test]
fn uncertain_aac_keeps_both_signatures_in_reports_and_respects_analysis_selection() {
    use crate::transcode::{AacConfidence, Signatures};
    let mut file = sample_file();
    file.detections = Detections::from_findings(false, false, true, "Two signatures".into());
    let both = Signatures {
        mp3: true,
        aac: Some(AacConfidence::Uncertain),
    };
    file.detections.transcode_signatures = Some(both);
    let mut report = crate::folder_report(std::path::Path::new("/music"), vec![file]);
    let json = build_json(&report).unwrap();
    let from_disk = parse_json(&json).unwrap();
    assert_eq!(
        from_disk.files[0].detections.transcode_signatures,
        Some(both)
    );
    let csv = build_csv(&from_disk);
    assert!(csv
        .lines()
        .next()
        .unwrap()
        .ends_with(",transcode_signatures,aac_confidence,analysis_error"));
    assert!(csv
        .lines()
        .nth(1)
        .unwrap()
        .ends_with(",MP3 + AAC,uncertain,"));
    report.files[0].restrict_to(crate::AnalysisSelection::from_names(["stereo"]).unwrap());
    assert_eq!(report.files[0].detections.transcode_signatures, None);
    assert!(build_csv(&report).lines().nth(1).unwrap().ends_with(",,,"));
    let legacy = parse_json(&build_json(&report).unwrap()).unwrap();
    assert!(legacy.files[0].detections.transcode_signatures.is_none());
}

#[test]
fn csv_distinguishes_unchecked_or_failed_measurements_from_real_zeroes() {
    use crate::AnalysisSelection;
    let mut silent = sample_file();
    silent.detections = Detections::digital_silence();
    silent.pcm_range = Some(crate::types::PcmRange { min: 0.0, max: 0.0 });
    silent.lattice_score = Some(0.0);
    silent.clipping = ClippingInfo::unmeasured();
    silent.discontinuities = Some(Default::default());
    let mut partial = silent.clone();
    partial.restrict_to(AnalysisSelection::from_names(["dropouts"]).unwrap());
    let mut failed = silent.clone();
    failed.error = Some("decode failed".into());
    let mut header = sample_file();
    header.detections = Detections::not_analyzed();
    header.clipping = ClippingInfo::unmeasured();
    header.pcm_range = None;
    header.samples_per_channel = None;
    header.lattice_score = Some(0.0);
    let csv = build_csv(&FolderReport {
        root: String::new(),
        files: vec![silent, partial, failed, header],
        has_flac: true,
    });
    let mut lines = csv.lines();
    let header = lines.next().unwrap();
    let rows = lines
        .map(|line| line.split(',').collect::<Vec<_>>())
        .collect::<Vec<_>>();
    for (name, expected) in [
        ("clipped", ["false", "", ""]),
        ("clip_events", ["0", "", ""]),
        ("peak_dbfs", ["", "", ""]),
        ("true_peak_dbtp", ["", "", ""]),
        ("suspected_clicks", ["0", "", ""]),
        ("suspected_dropouts", ["0", "0", ""]),
        ("upscaling", ["false", "", ""]),
        ("lattice_score", ["", "", ""]),
        ("raw_pcm_peak", ["0", "", ""]),
    ] {
        let i = header.split(',').position(|key| key == name).unwrap();
        assert_eq!([rows[0][i], rows[1][i], rows[2][i]], expected, "{name}");
        assert_eq!(rows[3][i], "", "header-only {name}");
    }
}

#[test]
fn csv_transcoding_false_requires_a_completed_search() {
    let mut unsupported = sample_file();
    unsupported.sample_rate = 96_000;
    let mut without_score = sample_file();
    without_score.duration_secs = 0.1;
    let mut measured = sample_file();
    measured.lattice_score = Some(0.0);
    let mut legacy_positive = sample_file();
    legacy_positive.detections =
        Detections::from_findings(false, false, true, "Codec signature detected".into());
    let csv = build_csv(&FolderReport {
        root: "/music".into(),
        files: vec![unsupported, without_score, measured, legacy_positive],
        has_flac: true,
    });
    let mut lines = csv.lines();
    let columns = lines.next().unwrap().split(',').collect::<Vec<_>>();
    let flag = columns
        .iter()
        .position(|&name| name == "transcoding")
        .unwrap();
    let score = columns
        .iter()
        .position(|&name| name == "lattice_score")
        .unwrap();
    let rows = lines
        .map(|line| line.split(',').collect::<Vec<_>>())
        .collect::<Vec<_>>();
    assert_eq!(
        rows.iter()
            .map(|row| [row[flag], row[score]])
            .collect::<Vec<_>>(),
        [["", ""], ["", ""], ["false", "0.0000"], ["true", ""]]
    );
}

#[test]
fn csv_header_only_dsd_has_no_authenticity_verdict() {
    let mut header = sample_file();
    header.format = "DSD64".into();
    header.badge = Some("DSD64 (unverified)".into());
    header.detections = Detections::from_findings(
        false,
        false,
        false,
        "DSD header verified. Content analysis is unavailable for this source profile.".into(),
    );
    let mut measured = header.clone();
    measured.badge = Some("DSD64".into());
    let csv = build_csv(&FolderReport {
        root: "/music".into(),
        files: vec![header, measured],
        has_flac: false,
    });
    let mut lines = csv.lines();
    let columns = lines.next().unwrap().split(',').collect::<Vec<_>>();
    let rows = lines
        .map(|line| line.split(',').collect::<Vec<_>>())
        .collect::<Vec<_>>();
    for (name, expected) in [
        ("badge", ["DSD64 (unverified)", "DSD64"]),
        ("status", ["Not analyzed", "Clean"]),
        ("upscaling", ["", "false"]),
        ("upsampling", ["", "false"]),
        ("transcoding", ["", ""]),
        ("lattice_score", ["", ""]),
    ] {
        let i = columns.iter().position(|&column| column == name).unwrap();
        assert_eq!([rows[0][i], rows[1][i]], expected, "{name}");
    }
}
