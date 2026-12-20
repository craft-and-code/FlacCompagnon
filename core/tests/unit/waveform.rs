use super::*;

#[test]
fn one_pass_file_envelope_keeps_the_stereo_peak_and_source_clock() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("source.wav");
    let mut wav = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 2,
            sample_rate: 8000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for frame in 0..800 {
        wav.write_sample(0_i16).unwrap();
        wav.write_sample(if frame == 520 { -16384_i16 } else { 0 })
            .unwrap();
    }
    wav.finalize().unwrap();
    let waveform = analyze_file(&path, None, &|| false).unwrap();
    assert_eq!(waveform.sample_rate, 8000);
    assert_eq!(waveform.duration_ms, 100);
    assert_eq!(waveform.peaks, vec![0., 0., 0.5, 0.]);
}
#[test]
fn bounded_envelope_retains_impulses_and_silent_regions_with_exact_clock() {
    let mut envelope = Envelope::new();
    for i in 0..1_000_001 {
        envelope.push(if i == 400_000 { 0.75 } else { 0. });
    }
    let result = envelope.finish(48000).unwrap();
    assert!(result.peaks.len() <= 2048);
    assert_eq!(result.duration_ms, 20833);
    assert_eq!(result.peaks.iter().filter(|peak| **peak > 0.).count(), 1);
    assert_eq!(
        result.peaks[(400_000 / result.bucket_frames) as usize],
        0.75
    );
    assert_eq!(result.peaks.last(), Some(&0.));
}

#[test]
fn rejected_packet_does_not_advance_and_overs_are_not_hidden() {
    let mut e = Envelope::new();
    assert!(e.push_interleaved(&[0., f32::NAN], 2).is_err());
    assert_eq!(e.frames(), 0);
    assert!(e.push_interleaved(&[0.], 2).is_err());
    assert_eq!(e.frames(), 0);
    e.push_interleaved(&[1.25, -0.2, 0., 0.], 2).unwrap();
    let w = e.finish(48000).unwrap();
    assert_eq!(w.peaks, vec![1.25]);
}
#[test]
fn splitting_packets_preserves_every_bucket() {
    let samples: Vec<f32> = (0..70001)
        .flat_map(|i| [if i == 65535 { 0.8 } else { 0.1 }, -0.2])
        .collect();
    let mut whole = Envelope::new();
    whole.push_interleaved(&samples, 2).unwrap();
    let mut split = Envelope::new();
    for block in samples.chunks(22) {
        split.push_interleaved(block, 2).unwrap();
    }
    assert_eq!(whole.finish(44100).unwrap(), split.finish(44100).unwrap());
}
