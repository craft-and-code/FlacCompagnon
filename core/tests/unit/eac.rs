use super::*;
fn log(crc: &str, null: &str) -> String {
    format!("Exact Audio Copy V1.8 from 15 July 2024\nEAC extraction logfile from 1 January 2024\nNull samples used in CRC calculations : {null}\n 1 | 0:00.00 | 0:00.01 | 0 | 0\nTrack  1\n Filename C:\\fictional\\01 Song.wav\n Test CRC {crc}\n Copy CRC {crc}\n Copy OK\nNo errors occurred\nEnd of status report\n")
}
#[test]
fn english_unicode_and_legacy_logs_keep_sessions_and_independent_evidence() {
    let source = log("12345678", "Yes");
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    assert_eq!(parsed.sessions.len(), 1);
    assert!(parsed.sessions[0].complete);
    assert_eq!(parsed.sessions[0].tracks[0].frames, Some(588));
    assert_eq!(parsed.sessions[0].tracks[0].test_copy, Status::Match);
    for little in [true, false] {
        let mut b = if little {
            vec![255, 254]
        } else {
            vec![254, 255]
        };
        for c in source.encode_utf16() {
            b.extend(if little {
                c.to_le_bytes()
            } else {
                c.to_be_bytes()
            });
        }
        assert_eq!(parse(&b).unwrap().unwrap().sessions.len(), 1);
    }
    let combined = format!("{source}{}", log("87654321", "No"));
    assert_eq!(
        parse(combined.as_bytes()).unwrap().unwrap().sessions.len(),
        2
    );
    assert!(parse(b"ordinary FlacCompagnon log").unwrap().is_none());
    assert!(parse(&[255, 254, 0]).is_err());
    assert!(parse(&vec![b'x'; MAX_LOG_BYTES + 1]).is_err());
}
#[test]
fn contradictions_truncation_and_checksum_presence_never_become_a_success() {
    let source = log("12345678", "Yes")
        .replace("Copy OK", "Suspicious position 0:01.00\nCopy OK")
        .replace("Copy CRC 12345678", "Copy CRC 87654321");
    let p = parse(source.as_bytes()).unwrap().unwrap();
    assert_eq!(p.sessions[0].extraction, Status::Error);
    assert_eq!(p.sessions[0].tracks[0].test_copy, Status::Mismatch);
    let source = log("12345678", "Yes").replace("End of status report", "");
    assert!(!parse(source.as_bytes()).unwrap().unwrap().sessions[0].complete);
    let source = format!(
        "{}==== Log checksum {} ====",
        log("12345678", "Yes"),
        "0".repeat(64)
    );
    assert_eq!(
        parse(source.as_bytes()).unwrap().unwrap().sessions[0].log_checksum,
        Status::Unsupported
    );
}
#[test]
fn french_and_windows_1252_are_explicitly_decoded() {
    let s = log("12345678", "Yes")
        .replace("Track  1", "Piste  1")
        .replace("Filename ", "Nom du fichier ")
        .replace("Copy CRC", "CRC copie")
        .replace("Copy OK", "Copie OK")
        .replace("No errors occurred", "Aucune erreur n'est survenue")
        .replace("End of status report", "Fin du rapport d'état")
        .replace(
            "Null samples used in CRC calculations : Yes",
            "Échantillons nuls utilisés : Oui",
        );
    assert!(parse(s.as_bytes()).unwrap().unwrap().sessions[0].complete);
    let bytes: Vec<u8> = s.chars().map(|c| c as u8).collect();
    let p = parse(&bytes).unwrap().unwrap();
    assert_eq!(p.encoding, "windows-1252");
    assert_eq!(p.sessions[0].include_null_samples, Some(true));
}
fn wav(path: &std::path::Path) {
    let mut writer = hound::WavWriter::create(
        path,
        hound::WavSpec {
            channels: 2,
            sample_rate: 44100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for _ in 0..147 {
        for v in [0_i16, 1, -1, 100, -200, 32767, -32768, 0] {
            writer.write_sample(v).unwrap();
        }
    }
    writer.finalize().unwrap();
}
#[test]
fn original_pcm_crc_matches_independent_zlib_vectors_and_retained_hashes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.wav");
    wav(&path);
    let mut c = Candidate {
        id: "track:example".into(),
        path: path.clone(),
        virtual_track: false,
        baseline: None,
    };
    for (null, crc) in [("Yes", "02B3869F"), ("No", "0C8172FA")] {
        let p = parse(log(crc, null).as_bytes()).unwrap().unwrap();
        let r = verify(&p, &[c.clone()], &|| false, &mut |_, _| {}).unwrap();
        assert_eq!(r[0].audio_crc, Status::Match, "{:?}", r[0]);
        assert_eq!(
            r[0].baseline,
            if c.baseline.is_some() {
                Status::Match
            } else {
                Status::Unknown
            }
        );
        c.baseline = r[0].file_digest.clone();
    }
    let parsed = parse(log("00000000", "Yes").as_bytes()).unwrap().unwrap();
    assert_eq!(
        verify(&parsed, &[c], &|| false, &mut |_, _| {}).unwrap()[0].audio_crc,
        Status::Mismatch
    );
}
#[test]
fn ambiguous_missing_virtual_and_cancelled_inputs_never_verify() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.wav");
    wav(&path);
    let c = Candidate {
        id: "a".into(),
        path,
        virtual_track: false,
        baseline: None,
    };
    let p = parse(log("02B3869F", "Yes").as_bytes()).unwrap().unwrap();
    for files in [
        vec![],
        vec![c.clone(), c.clone()],
        vec![Candidate {
            virtual_track: true,
            ..c.clone()
        }],
    ] {
        assert_eq!(
            verify(&p, &files, &|| false, &mut |_, _| {}).unwrap()[0].audio_crc,
            Status::Unsupported
        );
    }
    assert!(verify(&p, &[c], &|| true, &mut |_, _| {}).is_err());
}

#[test]
fn file_changes_are_compared_to_the_original_baseline_not_the_previous_observation() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.wav");
    wav(&path);
    let p = parse(log("00000000", "Yes").as_bytes()).unwrap().unwrap();
    let mut c = Candidate {
        id: "x".into(),
        path: path.clone(),
        virtual_track: false,
        baseline: None,
    };
    let first = verify(&p, &[c.clone()], &|| false, &mut |_, _| {}).unwrap();
    c.baseline = first[0].reference_digest.clone();
    let mut bytes = std::fs::read(&path).unwrap();
    let end = bytes.len() - 1;
    bytes[end] ^= 1;
    std::fs::write(path, bytes).unwrap();
    for _ in 0..2 {
        let r = verify(&p, &[c.clone()], &|| false, &mut |_, _| {}).unwrap();
        assert_eq!(r[0].baseline, Status::Mismatch);
        assert_eq!(r[0].reference_digest, c.baseline);
    }
}

#[test]
fn reference_encoded_flac_and_wav_share_the_crc_but_not_whole_file_hashes() {
    use flacenc::{component::BitRepr, error::Verify};
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.flac");
    let samples = [0, 1, -1, 100, -200, 32767, -32768, 0].repeat(147);
    let mut config = flacenc::config::Encoder::default();
    config.multithread = false;
    let config = config.into_verified().unwrap();
    let source = flacenc::source::MemSource::from_samples(&samples, 2, 16, 44100);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size).unwrap();
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).unwrap();
    let mut bytes = sink.as_slice().to_vec();
    std::fs::write(&path, &bytes).unwrap();
    let p = parse(log("02B3869F", "Yes").as_bytes()).unwrap().unwrap();
    let mut c = Candidate {
        id: "flac".into(),
        path: path.clone(),
        virtual_track: false,
        baseline: None,
    };
    let first = verify(&p, &[c.clone()], &|| false, &mut |_, _| {}).unwrap();
    assert_eq!(first[0].audio_crc, Status::Match, "{first:?}");
    assert_eq!(first[0].flac_md5.as_deref(), Some("Verified"));
    c.baseline = first[0].reference_digest.clone();
    // A standards-compliant padding metadata block leaves all decoded PCM unchanged.
    bytes[4] &= 0x7f;
    let mut tagged = bytes[..42].to_vec();
    tagged.extend([0x81, 0, 0, 4, 0, 0, 0, 0]);
    tagged.extend(&bytes[42..]);
    std::fs::write(&path, tagged).unwrap();
    let changed = verify(&p, &[c.clone()], &|| false, &mut |_, _| {}).unwrap();
    assert_eq!(changed[0].audio_crc, Status::Match);
    assert_eq!(changed[0].baseline, Status::Mismatch);
    assert_eq!(changed[0].flac_md5.as_deref(), Some("Verified"));
    let source = flacenc::source::MemSource::from_samples(&samples, 2, 16, 96000);
    let stream = flacenc::encode_with_fixed_block_size(&config, source, config.block_size).unwrap();
    let mut sink = flacenc::bitsink::ByteSink::new();
    stream.write(&mut sink).unwrap();
    std::fs::write(&path, sink.as_slice()).unwrap();
    let different_clock = verify(&p, &[c], &|| false, &mut |_, _| {}).unwrap();
    assert_eq!(
        different_clock[0].audio_crc,
        Status::Unsupported,
        "a changed clock is non-comparable, not corruption"
    );
}

#[test]
fn range_extractions_keep_file_fingerprints_without_claiming_track_crc_coverage() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.wav");
    wav(&path);
    let source = log("02B3869F", "Yes").replace("Track  1", "Selected range");
    assert!(recognizes(source.as_bytes()));
    let p = parse(source.as_bytes()).unwrap().unwrap();
    assert!(p.sessions[0].range);
    let c = Candidate {
        id: "image".into(),
        path,
        virtual_track: false,
        baseline: None,
    };
    let r = verify(&p, &[c], &|| false, &mut |_, _| {}).unwrap();
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].track, 0);
    assert_eq!(r[0].audio_crc, Status::Unsupported);
    assert!(r[0].file_digest.is_some());
}

#[test]
fn disc_folders_disambiguate_identical_basenames_without_opening_log_paths() {
    let dir = tempfile::tempdir().unwrap();
    let mut candidates = Vec::new();
    for disc in ["CD1", "CD2"] {
        let folder = dir.path().join(disc);
        std::fs::create_dir(&folder).unwrap();
        let path = folder.join("01 Song.wav");
        wav(&path);
        candidates.push(Candidate {
            id: disc.into(),
            path,
            virtual_track: false,
            baseline: None,
        });
    }
    let source = log("02B3869F", "Yes").replace("fictional", "CD2");
    let p = parse(source.as_bytes()).unwrap().unwrap();
    let r = verify(&p, &candidates, &|| false, &mut |_, _| {}).unwrap();
    assert_eq!(r[0].id.as_deref(), Some("CD2"));
    assert_eq!(r[0].audio_crc, Status::Match);
    let p = parse(log("02B3869F", "Yes").as_bytes()).unwrap().unwrap();
    assert_eq!(
        verify(&p, &candidates, &|| false, &mut |_, _| {}).unwrap()[0].audio_crc,
        Status::Unsupported
    );
}

#[test]
fn exact_toc_retains_unextracted_tracks_and_refuses_conflicting_boundaries() {
    let source =
        log("12345678", "Yes").replace("Track  1", " 2 | 0:00.01 | 0:00.01 | 1 | 1\nTrack  1");
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    let session = &parsed.sessions[0];
    assert_eq!(session.tracks.len(), 1);
    assert_eq!(session.toc.len(), 2);
    assert_eq!(
        session.toc[1],
        TocTrack {
            number: 2,
            start_sector: 1,
            end_sector: 1
        }
    );
    assert_eq!(session.toc[1].frames(), Some(588));
    let conflict = source.replace("Track  1", " 1 | 0:00.00 | 0:00.02 | 0 | 1\nTrack  1");
    let parsed = parse(conflict.as_bytes()).unwrap().unwrap();
    assert!(parsed.sessions[0].toc.is_empty());
    assert!(!parsed.sessions[0].warnings.is_empty());
    let mut old = serde_json::to_value(session).unwrap();
    old.as_object_mut().unwrap().remove("toc");
    assert!(serde_json::from_value::<Session>(old)
        .unwrap()
        .toc
        .is_empty());
}
