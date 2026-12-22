// A fictional XLD log in the layout XLD writes: header, settings, TOC,
// AccurateRip summary, "All Tracks", then one block per track.
use super::super::{parse, recognizes, verify, Candidate, Ripper, Status, TocTrack};

fn log(copy: &str, test: &str, read_errors: u32) -> String {
    format!(
        "X Lossless Decoder version 20240101 (160.0)

XLD extraction logfile from 2024-01-01 12:00:00 +0100

Fictional Artist / Fictional Album

Used drive  : FICTIONAL DRIVE (revision 1.00)
Media type  : Pressed CD

Ripper mode             : XLD Secure Ripper
Disable audio cache     : OK
Make use of C2 pointers : NO
Read offset correction  : 6
Max retry count         : 20
Gap status              : Analyzed, Appended

TOC of the extracted CD
     Track |   Start  |  Length  | Start sector | End sector
    ---------------------------------------------------------
        1  | 00:00:00 | 00:00:01 |         0    |         0
        2  | 00:00:01 | 00:00:01 |         1    |         1

AccurateRip Summary (DiscID: 00000001-00000002-01000001-2)
    Track 01 : OK (A2, v1+v2, confidence 5/5)
    ->All tracks accurately ripped.

All Tracks
    Album gain               : -9.00 dB
    CRC32 hash (test run)    : {test}
    CRC32 hash               : {copy}
    Statistics
        Read error                           : {read_errors}
        Jitter error (maybe fixed)           : 3
        Retry sector count                   : 2
        Damaged sector count                 : 0

Track 01
    Filename : /Users/fictional/Music/Fictional Album/01 Song.flac
    Pre-gap length : 00:02:00

    Track gain               : -9.00 dB
    CRC32 hash (test run)    : {test}
    CRC32 hash               : {copy}
    CRC32 hash (skip zero)   : 0C8172FA
    AccurateRip v1 signature : 12345678
    AccurateRip v2 signature : 87654321
        ->Accurately ripped (v1+v2, confidence 5/5)
    Statistics
        Read error                           : {read_errors}
        Jitter error (maybe fixed)           : 3
        Retry sector count                   : 2
        Damaged sector count                 : 0

No errors occurred

End of status report
"
    )
}

fn wav(path: &std::path::Path) {
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 44100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).unwrap();
    for _ in 0..147 {
        for v in [0_i16, 1, -1, 100, -200, 32767, -32768, 0] {
            writer.write_sample(v).unwrap();
        }
    }
    writer.finalize().unwrap();
}

#[test]
fn xld_logs_read_into_the_shared_evidence_model() {
    let source = log("02B3869F", "02B3869F", 0);
    assert!(recognizes(source.as_bytes()));
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    assert_eq!(parsed.ripper, Ripper::Xld);
    let s = &parsed.sessions[0];
    assert!(s.complete, "{:?}", s.warnings);
    assert_eq!(s.extraction, Status::Match);
    assert_eq!(s.include_null_samples, Some(true));
    assert_eq!(s.toc.len(), 2);
    assert_eq!(
        s.toc[1],
        TocTrack {
            number: 2,
            start_sector: 1,
            end_sector: 1
        }
    );
    assert_eq!(
        s.tracks.len(),
        1,
        "AccurateRip summary lines are not tracks"
    );
    let t = &s.tracks[0];
    assert_eq!(t.number, 1);
    assert_eq!(t.frames, Some(588));
    assert_eq!(
        t.filename.as_deref(),
        Some("/Users/fictional/Music/Fictional Album/01 Song.flac")
    );
    assert_eq!(t.copy_crc.as_deref(), Some("02B3869F"));
    assert_eq!(t.test_copy, Status::Match);
    assert!(t.problems.is_empty(), "maybe-fixed jitter is not a fault");
    assert_eq!(t.accurate_rip.len(), 1);
    assert!(s.settings.iter().any(|l| l.starts_with("Ripper mode")));
    // EAC logs keep their own label, and older reports default to it.
    let mut json = serde_json::to_value(&parsed).unwrap();
    json.as_object_mut().unwrap().remove("ripper");
    let old: super::super::Log = serde_json::from_value(json).unwrap();
    assert_eq!(old.ripper, Ripper::Eac);
}

#[test]
fn xld_faults_mismatches_and_signatures_never_become_a_success() {
    let p = parse(log("02B3869F", "02B3869F", 2).as_bytes())
        .unwrap()
        .unwrap();
    assert_eq!(p.sessions[0].extraction, Status::Error);
    assert_eq!(p.sessions[0].tracks[0].problems.len(), 1);
    let p = parse(log("02B3869F", "11111111", 0).as_bytes())
        .unwrap()
        .unwrap();
    assert_eq!(p.sessions[0].tracks[0].test_copy, Status::Mismatch);
    assert_eq!(p.sessions[0].extraction, Status::Error);
    let cut = log("02B3869F", "02B3869F", 0).replace("End of status report", "");
    let p = parse(cut.as_bytes()).unwrap().unwrap();
    assert!(!p.sessions[0].complete);
    assert_eq!(p.sessions[0].extraction, Status::Unknown);
    let signed = format!(
        "{}\n-----BEGIN XLD SIGNATURE-----\nAAAA\n-----END XLD SIGNATURE-----\n",
        log("02B3869F", "02B3869F", 0)
    );
    let p = parse(signed.as_bytes()).unwrap().unwrap();
    assert_eq!(p.sessions[0].log_checksum, Status::Unsupported);
    let twice = format!("{}{}", log("02B3869F", "02B3869F", 0), log("0", "0", 0));
    assert_eq!(parse(twice.as_bytes()).unwrap().unwrap().sessions.len(), 2);
}

#[test]
fn current_files_are_checked_against_the_xld_crc() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("01 Song.wav");
    wav(&path);
    let c = Candidate {
        id: "track".into(),
        path,
        virtual_track: false,
        baseline: None,
    };
    for (crc, expected) in [("02B3869F", Status::Match), ("0C8172FA", Status::Mismatch)] {
        let p = parse(log(crc, crc, 0).as_bytes()).unwrap().unwrap();
        let r = verify(&p, std::slice::from_ref(&c), &|| false, &mut |_, _| {}).unwrap();
        assert_eq!(r[0].audio_crc, expected, "{:?}", r[0]);
    }
}

#[test]
fn xld_image_rip_is_marked_as_range() {
    let source = log("02B3869F", "02B3869F", 0)
        .replace(
            "All Tracks\n",
            "All Tracks\n    Filename : /music/Album.flac\n",
        )
        .replace(
            "    Filename : /Users/fictional/Music/Fictional Album/01 Song.flac\n",
            "",
        );
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    let session = &parsed.sessions[0];
    assert!(session.complete);
    assert!(session.range);
    assert_eq!(session.tracks[0].copy_crc.as_deref(), Some("02B3869F"));
    assert_eq!(session.tracks[0].filename, None);
}

#[test]
fn xld_file_write_error_cannot_be_a_success() {
    let source = log("02B3869F", "02B3869F", 0).replace(
        "No errors occurred",
        "File write error : 1\nNo errors occurred",
    );
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    assert_eq!(parsed.sessions[0].extraction, Status::Error);
    assert_eq!(
        parsed.sessions[0].tracks[0].problems,
        ["File write error : 1"]
    );
}

#[test]
fn conflicting_xld_toc_does_not_supply_track_lengths() {
    let source = log("02B3869F", "02B3869F", 0).replace(
        "AccurateRip Summary",
        "1 | 00:00:00 | 00:00:02 | 0 | 1\n\nAccurateRip Summary",
    );
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    let session = &parsed.sessions[0];
    assert!(session.toc.is_empty());
    assert_eq!(session.tracks[0].frames, None);
}

#[test]
fn text_after_xld_end_cannot_replace_the_copy_crc() {
    let source = format!(
        "{}\nCRC32 hash : 11111111\n",
        log("02B3869F", "02B3869F", 0)
    );
    let parsed = parse(source.as_bytes()).unwrap().unwrap();
    assert_eq!(
        parsed.sessions[0].tracks[0].copy_crc.as_deref(),
        Some("02B3869F")
    );
}
