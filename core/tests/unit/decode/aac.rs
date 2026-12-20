use super::*;

#[test]
fn shared_aac_analysis_and_spectra_use_trimmed_duration_and_codec_channels() {
    for (name, rate, channels, frames) in [
        ("mono441", 44100, 1usize, 10001u64),
        ("stereo48", 48000, 2, 48013),
        ("stereo96", 96000, 2, 12037),
        ("coarse48", 48000, 2, 48013),
        ("short48", 48000, 1, 121),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/native-aac")
            .join(format!("{name}.m4a"));
        let before = std::fs::read(&path).unwrap();
        let metadata = probe_info(&path).unwrap();
        assert_eq!(
            (metadata.sample_rate, metadata.channels, metadata.bits),
            (rate, channels, None)
        );
        let analysis = crate::decode::decode_and_analyze(&path).unwrap();
        assert_eq!(
            (
                analysis.sample_rate,
                analysis.channels,
                analysis.declared_bits
            ),
            (rate, channels, None)
        );
        assert!((analysis.duration_secs - frames as f64 / f64::from(rate)).abs() < 1e-10);
        let mut samples = 0usize;
        let (info, read) = crate::decode::visit_pcm(
            &path,
            &mut |pcm| {
                assert!(pcm.iter().all(|v| v.is_finite()));
                samples += pcm.len();
                Ok(())
            },
            &|| false,
        )
        .unwrap();
        assert_eq!(
            (info.channels, read, samples),
            (channels, frames, frames as usize * channels)
        );
        if frames > 1024 {
            crate::spectrogram::analyze_file(
                &path,
                &crate::spectrogram::AnalysisOptions {
                    width: 64,
                    height: 64,
                    ..Default::default()
                },
                None,
                &|| false,
            )
            .unwrap();
        }
        let calls = std::cell::Cell::new(0);
        let mut published = 0;
        let result = crate::decode::visit_pcm(
            &path,
            &mut |pcm| {
                published += pcm.len();
                Ok(())
            },
            &|| {
                calls.set(calls.get() + 1);
                calls.get() > 3
            },
        );
        assert!(result.unwrap_err().to_string().contains("cancelled"));
        assert_eq!(published, 0, "cancelled during priming, before valid PCM");
        assert_eq!(std::fs::read(path).unwrap(), before);
    }
}

#[test]
fn incomplete_aac_is_an_error_in_analysis_and_spectral_visits() {
    let original = include_bytes!("../../fixtures/native-aac/stereo48.m4a");
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("damaged.m4a");
    let mut bytes = original.to_vec();
    let table = bytes.windows(4).position(|b| b == b"stsz").unwrap() + 4;
    let count = u32::from_be_bytes(bytes[table + 8..table + 12].try_into().unwrap()) as usize;
    let last = table + 12 + (count - 1) * 4;
    let missing = u32::from_be_bytes(bytes[last..last + 4].try_into().unwrap()) as usize;
    bytes.truncate(bytes.len() - missing);
    let mdat = bytes.windows(4).position(|b| b == b"mdat").unwrap() - 4;
    let length = (bytes.len() - mdat) as u32;
    bytes[mdat..mdat + 4].copy_from_slice(&length.to_be_bytes());
    std::fs::write(&path, &bytes).unwrap();
    assert!(crate::decode::decode_and_analyze(&path).is_err());
    assert!(crate::decode::decode_to_pcm(&path).is_err());
    assert!(crate::decode::visit_pcm(&path, &mut |_| Ok(()), &|| false).is_err());
    assert!(crate::spectrogram::analyze_file(
        &path,
        &crate::spectrogram::AnalysisOptions::default(),
        None,
        &|| false
    )
    .is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

#[test]
fn sample_accurate_aac_crop_cannot_be_reported_as_the_original_duration() {
    let original = include_bytes!("../../fixtures/native-aac/stereo48.m4a");
    let edit = original.windows(4).position(|b| b == b"elst").unwrap() + 4;
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("edited.m4a");
    for duration in [48012u32, 48014] {
        let mut bytes = original.to_vec();
        bytes[edit + 8..edit + 12].copy_from_slice(&duration.to_be_bytes());
        std::fs::write(&path, &bytes).unwrap();
        assert!(
            crate::decode::decode_and_analyze(&path).is_err(),
            "cannot ignore a sample-accurate {duration}-frame edit"
        );
        assert!(crate::decode::decode_to_pcm(&path).is_err());
        let mut published = 0;
        assert!(crate::decode::visit_pcm(
            &path,
            &mut |pcm| {
                published += pcm.len();
                Ok(())
            },
            &|| false
        )
        .is_err());
        assert_eq!(published, 0);
        assert!(crate::spectrogram::analyze_file(
            &path,
            &crate::spectrogram::AnalysisOptions::default(),
            None,
            &|| false
        )
        .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
}

#[test]
fn multi_packet_aac_priming_keeps_exact_analysis_duration_and_cancellation() {
    let original = include_bytes!("../../fixtures/native-aac/stereo48.m4a");
    let mut bytes = original.to_vec();
    let edit = bytes.windows(4).position(|b| b == b"elst").unwrap() + 4;
    let movie = bytes.windows(4).position(|b| b == b"mvhd").unwrap() + 4;
    let track = bytes.windows(4).position(|b| b == b"tkhd").unwrap() + 4;
    let duration = 46925u32;
    bytes[edit + 8..edit + 12].copy_from_slice(&duration.to_be_bytes());
    bytes[edit + 12..edit + 16].copy_from_slice(&2112u32.to_be_bytes());
    bytes[movie + 16..movie + 20].copy_from_slice(&duration.to_be_bytes());
    bytes[track + 20..track + 24].copy_from_slice(&duration.to_be_bytes());
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("long-priming.m4a");
    std::fs::write(&path, &bytes).unwrap();
    let analysis = crate::decode::decode_and_analyze(&path).unwrap();
    assert_eq!((analysis.sample_rate, analysis.channels), (48000, 2));
    assert!((analysis.duration_secs - f64::from(duration) / 48000.0).abs() < 1e-10);
    let (_, frames) = crate::decode::visit_pcm(&path, &mut |_| Ok(()), &|| false).unwrap();
    assert_eq!(frames, u64::from(duration));
    let retired = std::cell::Cell::new(false);
    let mut published = 0;
    let result = crate::decode::visit_pcm(
        &path,
        &mut |pcm| {
            published += pcm.len() / 2;
            if !pcm.is_empty() {
                retired.set(true);
            }
            Ok(())
        },
        &|| retired.get(),
    );
    assert!(result.unwrap_err().to_string().contains("cancelled"));
    assert_eq!(published, 960, "no second valid packet after cancellation");
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

/// Analysis and spectral visits both fail, publishing no PCM, with the
/// profile's own explanation rather than a decode of the wrong length.
fn assert_refused(bytes: &[u8], reason: &str) {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("encoder.m4a");
    std::fs::write(&path, bytes).unwrap();
    let error = crate::decode::decode_and_analyze(&path).err().unwrap();
    assert!(error.to_string().contains(reason), "{error}");
    let mut published = 0;
    assert!(crate::decode::visit_pcm(
        &path,
        &mut |pcm| {
            published += pcm.len();
            Ok(())
        },
        &|| false
    )
    .is_err());
    assert_eq!(published, 0);
}

// FFmpeg 9.1 stream-copies stereo48.m4a with the same 48013-frame edit from
// media time 1024, but writes 48 full STTS deltas (49152 media frames)
// instead of 47 full deltas and a final 909. Documented in shared-audio.md.
#[test]
fn ffmpeg_9_1_aac_m4a_with_full_final_packet_is_refused_explicitly() {
    let mut bytes = include_bytes!("../../fixtures/native-aac/stereo48.m4a").to_vec();
    let at = |bytes: &[u8], kind: &[u8]| bytes.windows(4).position(|b| b == kind).unwrap() + 4;
    let timing = at(&bytes, b"stts");
    assert_eq!(bytes[timing + 16..timing + 24], [0, 0, 0, 1, 0, 0, 3, 141]);
    bytes[timing + 20..timing + 24].copy_from_slice(&1024u32.to_be_bytes());
    let media = at(&bytes, b"mdhd");
    assert_eq!(bytes[media + 16..media + 20], 49037u32.to_be_bytes());
    bytes[media + 16..media + 20].copy_from_slice(&49152u32.to_be_bytes());
    assert_refused(&bytes, "one explicit full-track edit");
}

// afconvert writes no edit list; its priming and length live only in iTunSMPB.
#[test]
fn afconvert_aac_m4a_without_edit_list_is_refused_explicitly() {
    let mut bytes = include_bytes!("../../fixtures/native-aac/stereo48.m4a").to_vec();
    let edits = bytes.windows(4).position(|b| b == b"edts").unwrap();
    bytes[edits..edits + 4].copy_from_slice(b"free");
    assert_refused(&bytes, "missing AAC MP4 timing header");
}
