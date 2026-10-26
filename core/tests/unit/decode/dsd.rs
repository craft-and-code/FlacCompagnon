use super::*;
use std::io::Cursor;

struct CancelOnRead<'a> {
    reader: Cursor<Vec<u8>>,
    cancelled: &'a std::cell::Cell<bool>,
}
impl Read for CancelOnRead<'_> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let n = self.reader.read(buffer)?;
        self.cancelled.set(true);
        Ok(n)
    }
}

fn analyze_pcm_output(
    stdout: &mut impl Read,
    channels: usize,
    decoded_rate: u32,
    selection: crate::AnalysisSelection,
) -> Result<(StreamAnalyzer, u64), AnalysisError> {
    let mut analyzer = StreamAnalyzer::new_selected(channels, decoded_rate, selection);
    let frames = visit_pcm_frames(
        stdout,
        channels,
        None,
        &mut |frame| {
            analyzer.push_frame(frame, None);
            Ok(())
        },
        &|| false,
    )?;
    Ok((analyzer, frames))
}

fn selection() -> crate::AnalysisSelection {
    crate::AnalysisSelection::from_names(["dc-offset"]).expect("known analysis")
}

#[test]
fn pcm_frames_split_across_pipe_reads_keep_channel_alignment() {
    // 65536 bytes per read cannot hold a whole number of 3-channel frames.
    let samples = [0.25f32, -0.5, 0.125].repeat(6000);
    let bytes: Vec<_> = samples
        .iter()
        .flat_map(|sample| sample.to_le_bytes())
        .collect();
    let (analyzer, count) = analyze_pcm_output(&mut Cursor::new(bytes), 3, 352_800, selection())
        .expect("complete float frames");
    assert_eq!(count, 6000);
    assert_eq!(
        analyzer
            .finish(352_800, None)
            .dc_offset
            .expect("channel means")
            .channel_means,
        vec![0.25, -0.5, 0.125]
    );
}

#[test]
fn successful_ffmpeg_exit_cannot_hide_a_partial_pcm_frame() {
    let mut bytes = 0.25f32.to_le_bytes().to_vec();
    bytes.push(0);
    assert!(analyze_pcm_output(&mut Cursor::new(bytes), 1, 352_800, selection()).is_err());
}

#[test]
fn non_finite_ffmpeg_samples_are_rejected() {
    for sample in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
        assert!(analyze_pcm_output(
            &mut Cursor::new(sample.to_le_bytes()),
            1,
            352_800,
            selection(),
        )
        .is_err());
    }
}

#[test]
fn invalid_dsd_parameters_are_rejected_before_spawning_ffmpeg() {
    for (channels, rate) in [(0, 352_800), (usize::MAX, 352_800), (2, 0)] {
        assert!(decode_and_analyze_dsd(
            "nonexistent-ffmpeg",
            Path::new("missing.dsf"),
            channels,
            rate,
        )
        .is_err());
    }
}

fn float_wave(rate: u32, channels: u16) -> Vec<u8> {
    let mut cursor = Cursor::new(Vec::new());
    let mut writer = hound::WavWriter::new(
        &mut cursor,
        hound::WavSpec {
            channels,
            sample_rate: rate,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )
    .unwrap();
    for _ in 0..channels {
        writer.write_sample(0.25f32).unwrap();
    }
    writer.finalize().unwrap();
    cursor.into_inner()
}

#[test]
fn changed_external_rate_or_channels_never_reach_the_sink() {
    for (rate, channels) in [(1_411_200, 2), (705_600, 1), (705_600, 2)] {
        let mut published = false;
        let result = visit_pcm_output(
            &mut Cursor::new(float_wave(rate, channels)),
            1,
            1_411_200,
            None,
            &mut |_| {
                published = true;
                Ok(())
            },
            &|| false,
        );
        let error = result.expect_err("external properties must match");
        assert!(error.to_string().contains("format changed"));
        assert!(!published);
    }
}

#[test]
fn cancellation_during_external_header_read_never_reaches_the_sink() {
    use std::cell::Cell;
    let cancelled = Cell::new(false);
    let mut reader = CancelOnRead {
        reader: Cursor::new(float_wave(352_800, 1)),
        cancelled: &cancelled,
    };
    let mut published = false;
    let result = visit_pcm_output(
        &mut reader,
        1,
        352_800,
        None,
        &mut |_| {
            published = true;
            Ok(())
        },
        &|| cancelled.get(),
    );
    assert!(result.unwrap_err().to_string().contains("cancelled"));
    assert!(!published);
}

#[test]
fn cancellation_at_pcm_eof_is_not_reported_as_completed_analysis() {
    use std::cell::Cell;
    struct CancelAtEof<'a> {
        reader: Cursor<Vec<u8>>,
        cancelled: &'a Cell<bool>,
    }
    impl Read for CancelAtEof<'_> {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            let n = self.reader.read(buffer)?;
            if n == 0 {
                self.cancelled.set(true);
            }
            Ok(n)
        }
    }
    let cancelled = Cell::new(false);
    let mut reader = CancelAtEof {
        reader: Cursor::new(float_wave(352_800, 1)),
        cancelled: &cancelled,
    };
    let mut frames = 0;
    let result = visit_pcm_output(
        &mut reader,
        1,
        352_800,
        None,
        &mut |_| {
            frames += 1;
            Ok(())
        },
        &|| cancelled.get(),
    );
    assert_eq!(frames, 1);
    assert!(cancelled.get());
    assert!(
        result.is_err(),
        "cancelled EOF returned a completed result: {result:?}"
    );
}

#[test]
fn cancellation_during_pcm_read_never_reaches_the_sink() {
    let cancelled = std::cell::Cell::new(false);
    let mut reader = CancelOnRead {
        reader: Cursor::new([0.25f32; 4].iter().flat_map(|v| v.to_le_bytes()).collect()),
        cancelled: &cancelled,
    };
    let mut frames = 0;
    let result = visit_pcm_frames(
        &mut reader,
        1,
        None,
        &mut |_| {
            frames += 1;
            Ok(())
        },
        &|| cancelled.get(),
    );
    assert!(result.unwrap_err().to_string().contains("cancelled"));
    assert_eq!(frames, 0, "PCM arriving after cancellation was published");
}

#[test]
fn cancellation_from_pcm_sink_stops_the_current_packet() {
    let cancelled = std::cell::Cell::new(false);
    let bytes: Vec<_> = [0.25f32; 4].iter().flat_map(|v| v.to_le_bytes()).collect();
    let mut frames = 0;
    let result = visit_pcm_frames(
        &mut Cursor::new(bytes),
        1,
        None,
        &mut |_| {
            frames += 1;
            cancelled.set(true);
            Ok(())
        },
        &|| cancelled.get(),
    );
    assert!(result.unwrap_err().to_string().contains("cancelled"));
    assert_eq!(
        frames, 1,
        "another frame was published after its sink cancelled"
    );
}

#[test]
fn declared_source_length_bounds_the_external_pcm_stream() {
    let bytes: Vec<_> = [0.25f32; 4].iter().flat_map(|v| v.to_le_bytes()).collect();
    for expected in [3u64, 4, 5] {
        let mut received = 0;
        let result = visit_pcm_frames(
            &mut Cursor::new(&bytes),
            1,
            Some(expected),
            &mut |_| {
                received += 1;
                Ok(())
            },
            &|| false,
        );
        assert_eq!(
            result.is_ok(),
            expected == 4,
            "expected {expected}: {result:?}"
        );
        assert_eq!(received, expected.min(4));
    }
}
