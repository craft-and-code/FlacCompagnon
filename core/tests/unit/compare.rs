use super::*;

use crate::decode::PcmAudio;

fn pcm(samples: Vec<f32>) -> PcmAudio {
    PcmAudio {
        samples,
        sample_rate: 44_100,
        channels: 2,
    }
}

fn compare_pcm(a: &PcmAudio, b: &PcmAudio) -> Comparison {
    let mut a_chunks = a.samples.chunks(256);
    let mut b_chunks = b.samples.chunks(126);
    compare(
        Input::new(a.sample_rate, a.channels, None, || {
            Ok(a_chunks
                .next()
                .map(|chunk| chunk.iter().copied().map(f64::from).collect()))
        }),
        Input::new(b.sample_rate, b.channels, None, || {
            Ok(b_chunks
                .next()
                .map(|chunk| chunk.iter().copied().map(f64::from).collect()))
        }),
    )
    .unwrap()
}
fn music(lead: usize, frames: usize) -> Vec<f32> {
    let mut v = vec![0.0; lead * 2];
    for i in 0..frames {
        let s = ((i as f32) * 0.05).sin() * 0.5;
        v.extend([s, -s]);
    }
    v
}

#[test]
fn the_same_audio_after_a_shifted_start_is_identical() {
    let r = compare_pcm(&pcm(music(10, 1000)), &pcm(music(16, 1000)));
    assert_eq!(r.offset_frames, 6);
    assert!(r.identical, "{r:?}");
    assert_eq!(r.differing, 0);
    assert_eq!(r.max_difference_dbfs, None);
}

#[test]
fn a_different_level_differs_and_reports_how_much() {
    let louder: Vec<f32> = music(10, 1000).iter().map(|s| s * 0.5).collect();
    let r = compare_pcm(&pcm(music(10, 1000)), &pcm(louder));
    assert!(!r.identical);
    assert!(r.differing > 1900, "{r:?}");
    let db = r.max_difference_dbfs.unwrap();
    assert!((-13.0..=-11.0).contains(&db), "{db}");
}

#[test]
fn length_and_format_differences_are_not_identical() {
    let r = compare_pcm(&pcm(music(10, 1000)), &pcm(music(10, 990)));
    assert!(!r.identical);
    assert_eq!(r.differing, 0);
    assert_eq!(r.length_difference_frames, -10);
    let mut other = pcm(music(10, 1000));
    other.sample_rate = 48_000;
    let r = compare_pcm(&pcm(music(10, 1000)), &other);
    assert!(r.incomparable.is_some());
    assert!(!r.identical);
}

#[test]
fn different_openings_do_not_trigger_alignment() {
    let a = pcm(music(10, 1000));
    let b = pcm(music(16, 1000).into_iter().map(|sample| -sample).collect());
    let result = compare_pcm(&a, &b);
    assert_eq!(result.offset_frames, 0);
    assert!(!result.identical);
}

#[test]
fn alignment_does_not_discard_quiet_audio() {
    let a = pcm(music(10, 1000));
    let mut b = pcm(music(16, 1000));
    b.samples[0] = ONSET as f32 / 2.0;
    let result = compare_pcm(&a, &b);
    assert_eq!(result.offset_frames, 0);
    assert!(!result.identical);
}

#[test]
fn integer_precision_is_never_silently_truncated() {
    let dir = tempfile::tempdir().unwrap();
    let write = |name, bits, sample| {
        let path = dir.path().join(name);
        let mut writer = hound::WavWriter::create(
            &path,
            hound::WavSpec {
                channels: 1,
                sample_rate: 44_100,
                bits_per_sample: bits,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        writer.write_sample::<i32>(sample).unwrap();
        writer.write_sample::<i32>(0).unwrap();
        writer.finalize().unwrap();
        path
    };
    let a24 = write("a24.wav", 24, 4_194_304);
    let b24 = write("b24.wav", 24, 4_194_305);
    let result = compare_files(&a24, &b24).unwrap();
    assert_eq!(result.differing, 1);
    assert!(!result.identical);

    let a32 = write("a32.wav", 32, 1_073_741_824);
    let b32 = write("b32.wav", 32, 1_073_741_825);
    let result = compare_files(&a32, &b32).unwrap();
    assert_eq!(result.differing, 1);
    assert!(!result.identical);
}

#[test]
fn empty_pcm_is_incomparable() {
    let result = compare_pcm(&pcm(vec![]), &pcm(vec![]));
    assert!(result.incomparable.is_some());
}

#[test]
fn different_packet_boundaries_preserve_the_comparison_past_the_opening() {
    let a = music(0, 220_000);
    let mut b = a.clone();
    b[419_071] = 0.0;
    let result = compare_pcm(&pcm(a), &pcm(b));
    assert_eq!(result.compared, 440_000);
    assert_eq!(result.differing, 1);
    assert_eq!(result.length_difference_frames, 0);
}

#[test]
fn matching_samples_on_different_surround_speakers_are_incomparable() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("surround-back.wav");
    let b = dir.path().join("surround-side.wav");
    let mut writer = hound::WavWriter::create(
        &a,
        hound::WavSpec {
            channels: 6,
            sample_rate: 48_000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for sample in [100_i16, 200, 300, 400, 500, 600] {
        writer.write_sample(sample).unwrap();
    }
    writer.finalize().unwrap();

    // WAVEFORMATEXTENSIBLE stores the speaker mask after the valid-bit count.
    // Replace the rear pair with the side pair, keeping all six samples equal.
    let mut bytes = std::fs::read(&a).unwrap();
    assert_eq!(&bytes[40..44], &0x3f_u32.to_le_bytes());
    bytes[40..44].copy_from_slice(&0x60f_u32.to_le_bytes());
    std::fs::write(&b, bytes).unwrap();

    assert!(compare_files(&a, &a).unwrap().identical);
    let result = compare_files(&a, &b).unwrap();
    assert!(!result.identical);
    assert!(result.incomparable.unwrap().contains("speaker"));
    assert_eq!(result.compared, 0);
}
