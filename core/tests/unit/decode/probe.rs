use super::*;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use symphonia::core::{
    errors::{Error as SymError, Result as SymResult},
    formats::{Cue, Packet, SeekMode, SeekTo, SeekedTo, Track},
    meta::Metadata,
};

struct RetireAfterRead {
    inner: Box<dyn FormatReader>,
    retired: Arc<AtomicBool>,
}
impl FormatReader for RetireAfterRead {
    fn try_new(_: MediaSourceStream, _: &FormatOptions) -> SymResult<Self> {
        Err(SymError::Unsupported(
            "test wrapper installed after probing",
        ))
    }
    fn cues(&self) -> &[Cue] {
        self.inner.cues()
    }
    fn metadata(&mut self) -> Metadata<'_> {
        self.inner.metadata()
    }
    fn seek(&mut self, mode: SeekMode, to: SeekTo) -> SymResult<SeekedTo> {
        self.inner.seek(mode, to)
    }
    fn tracks(&self) -> &[Track] {
        self.inner.tracks()
    }
    fn default_track(&self) -> Option<&Track> {
        self.inner.default_track()
    }
    fn next_packet(&mut self) -> SymResult<Packet> {
        let packet = self.inner.next_packet()?;
        self.retired.store(true, Ordering::SeqCst);
        Ok(packet)
    }
    fn into_inner(self: Box<Self>) -> MediaSourceStream {
        self.inner.into_inner()
    }
}

#[test]
fn cancellation_during_codec_packet_read_never_publishes_retired_pcm() {
    for name in [
        "native-opus/opus-mono.opus",
        "native-opus/opus-stereo.opus",
        "native-aac/mono441.m4a",
        "native-aac/stereo48.m4a",
        "native-alac/mono16.m4a",
        "native-alac/stereo24.m4a",
        "native-alac/surround16-layout.m4a",
        "native-opus/opus-family1-8.opus",
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name);
        let mut source = probe(&path, true).unwrap();
        let retired = Arc::new(AtomicBool::new(false));
        source.format = Box::new(RetireAfterRead {
            inner: source.format,
            retired: retired.clone(),
        });
        let mut published = 0;
        let result = source.visit_decoded(&|| retired.load(Ordering::SeqCst), &mut |chunk| {
            published += chunk.frames();
            Ok(())
        });
        assert!(result.unwrap_err().to_string().contains("cancelled"));
        assert_eq!(
            published, 0,
            "{name}: no publication after retirement during read"
        );
    }
}

#[test]
fn native_alac_analysis_retains_the_codec_clock_precision_and_duration() {
    for (name, rate, channels, bits, frames) in [
        ("mono16", 44100, 1, 16, 10001u32),
        ("stereo24", 96000, 2, 24, 48013),
        ("layout3-16", 48000, 3, 16, 10001),
        ("layout4-16", 48000, 4, 16, 10001),
        ("layout5-16", 48000, 5, 16, 10001),
        ("surround16-layout", 48000, 6, 16, 10001),
        ("layout7-16", 48000, 7, 16, 10001),
        ("layout8-16", 48000, 8, 16, 10001),
    ] {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/native-alac")
            .join(format!("{name}.m4a"));
        let info = probe_info(&path).unwrap();
        assert_eq!(
            (info.sample_rate, info.channels, info.bits),
            (rate, channels, Some(bits))
        );
        let analysis = crate::decode::decode_and_analyze(&path).unwrap();
        assert_eq!(
            (
                analysis.sample_rate,
                analysis.channels,
                analysis.declared_bits
            ),
            (rate, channels, Some(bits))
        );
        assert!((analysis.duration_secs - f64::from(frames) / f64::from(rate)).abs() < 1e-10);
        let (_, frames_read) = crate::decode::visit_pcm(&path, &mut |_| Ok(()), &|| false).unwrap();
        assert_eq!(frames_read, u64::from(frames));
    }
}

#[test]
fn alac_media_clock_ticks_are_not_mistaken_for_pcm_sample_frames() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/native-alac/stereo24-clock192k.m4a");
    let source = probe(&path, true).unwrap();
    assert_eq!(source.params.n_frames, Some(96026));
    assert_eq!(source.params.time_base.unwrap().denom, 192000);
    let decoded = crate::decode::decode_to_pcm(&path).unwrap();
    assert_eq!(decoded.samples.len(), 48013 * 2);
    let analysis = crate::decode::decode_and_analyze(&path).unwrap();
    assert!((analysis.duration_secs - 48013.0 / 96000.0).abs() < 1e-10);
    let (_, frames) = crate::decode::visit_pcm(&path, &mut |_| Ok(()), &|| false).unwrap();
    assert_eq!(frames, 48013);
}

#[test]
fn malformed_alac_codec_state_returns_errors_in_analysis_and_spectral_visits() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("malformed.m4a");
    let mut bytes = include_bytes!("../../fixtures/native-alac/stereo24.m4a").to_vec();
    let packet = bytes.windows(4).position(|b| b == b"mdat").unwrap() + 4;
    bytes[packet + 2] ^= 16;
    std::fs::write(&path, bytes).unwrap();
    let analysis =
        std::panic::catch_unwind(|| crate::decode::decode_and_analyze(&path).map(|_| ()));
    assert!(
        analysis.is_ok(),
        "malformed ALAC must not unwind out of full analysis"
    );
    assert!(analysis.unwrap().is_err());
    let mut published = 0;
    let spectral = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        crate::decode::visit_pcm(
            &path,
            &mut |samples| {
                published += samples.len();
                Ok(())
            },
            &|| false,
        )
    }));
    assert!(spectral.is_ok());
    assert!(spectral.unwrap().is_err());
    assert_eq!(published, 0);
}

#[test]
fn header_only_alac_keeps_properties_for_an_unadmitted_multichannel_layout() {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/native-alac/surround16.m4a");
    let info = probe_info(&path).unwrap();
    assert_eq!(
        (info.sample_rate, info.channels, info.bits),
        (48000, 6, Some(16))
    );
    assert!(probe(&path, true).is_err());
}

#[test]
fn alac_analysis_and_spectral_visits_refuse_both_exact_length_mismatches() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("inconsistent.m4a");
    let original = include_bytes!("../../fixtures/native-alac/stereo24.m4a");
    let header = original.windows(4).position(|b| b == b"mdhd").unwrap() + 4;
    assert_eq!(original[header], 0);
    for frames in [47913u32, 48113] {
        let mut bytes = original.to_vec();
        bytes[header + 16..header + 20].copy_from_slice(&frames.to_be_bytes());
        std::fs::write(&path, &bytes).unwrap();
        assert!(crate::decode::decode_to_pcm(&path).is_err());
        assert!(
            crate::decode::decode_and_analyze(&path).is_err(),
            "analysis must reject an inconsistent exact ALAC duration: {frames}"
        );
        let mut published = 0;
        assert!(crate::decode::visit_pcm(
            &path,
            &mut |samples| {
                published += samples.len() / 2;
                Ok(())
            },
            &|| false
        )
        .is_err());
        assert!(
            published <= frames as usize,
            "no packet beyond the exact bound"
        );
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
fn coarse_alac_media_clock_retains_complete_samples_but_refuses_a_missing_packet() {
    let complete = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/native-alac/stereo24-clock48k.m4a");
    let analysis = crate::decode::decode_and_analyze(&complete).unwrap();
    assert!((analysis.duration_secs - 48013.0 / 96000.0).abs() < 1e-10);
    let source = probe(&complete, true).unwrap();
    assert_eq!(
        aede_audio::decode::declared_pcm_frames(&source.params).unwrap(),
        None
    );
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("missing-packet.m4a");
    let mut bytes = std::fs::read(&complete).unwrap();
    let sizes = bytes.windows(4).position(|b| b == b"stsz").unwrap() + 4;
    let count = u32::from_be_bytes(bytes[sizes + 8..sizes + 12].try_into().unwrap()) as usize;
    let last = sizes + 12 + (count - 1) * 4;
    let missing = u32::from_be_bytes(bytes[last..last + 4].try_into().unwrap()) as usize;
    bytes.truncate(bytes.len() - missing);
    let mdat = bytes.windows(4).position(|b| b == b"mdat").unwrap() - 4;
    let extent = (bytes.len() - mdat) as u32;
    bytes[mdat..mdat + 4].copy_from_slice(&extent.to_be_bytes());
    std::fs::write(&path, &bytes).unwrap();
    assert!(
        crate::decode::decode_and_analyze(&path).is_err(),
        "an absent ALAC packet is not EOF"
    );
    assert!(crate::decode::visit_pcm(&path, &mut |_| Ok(()), &|| false).is_err());
    assert!(crate::decode::decode_to_pcm(&path).is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

#[test]
fn coarse_alac_packet_cannot_publish_pcm_from_an_inconsistent_duration() {
    let original = include_bytes!("../../fixtures/native-alac/stereo24-clock48k.m4a");
    let sizes = original.windows(4).position(|b| b == b"stsz").unwrap() + 4;
    let count = u32::from_be_bytes(original[sizes + 8..sizes + 12].try_into().unwrap()) as usize;
    let packet_sizes: Vec<_> = (0..count)
        .map(|i| {
            let at = sizes + 12 + 4 * i;
            u32::from_be_bytes(original[at..at + 4].try_into().unwrap()) as usize
        })
        .collect();
    let audio = original.windows(4).position(|b| b == b"mdat").unwrap() + 4;
    let last = audio + packet_sizes[..count - 1].iter().sum::<usize>();
    let mut bytes = original[..audio].to_vec();
    bytes.extend_from_slice(&original[last..last + packet_sizes[count - 1]]);
    bytes.extend_from_slice(&original[audio + packet_sizes[0]..]);
    bytes[sizes + 12..sizes + 16].copy_from_slice(&(packet_sizes[count - 1] as u32).to_be_bytes());
    let extent = (bytes.len() - (audio - 8)) as u32;
    bytes[audio - 8..audio - 4].copy_from_slice(&extent.to_be_bytes());
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("inconsistent-packet.m4a");
    std::fs::write(&path, &bytes).unwrap();
    let mut published = 0;
    assert!(
        crate::decode::visit_pcm(
            &path,
            &mut |samples| {
                published += samples.len();
                Ok(())
            },
            &|| false
        )
        .is_err(),
        "all packets present does not prove that their PCM durations agree"
    );
    assert_eq!(published, 0);
    assert!(crate::decode::decode_and_analyze(&path).is_err());
    assert!(crate::decode::decode_to_pcm(&path).is_err());
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}
