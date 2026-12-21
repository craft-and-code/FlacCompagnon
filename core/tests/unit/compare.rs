use super::*;

fn pcm(samples: Vec<f32>) -> PcmAudio {
    PcmAudio {
        samples,
        sample_rate: 44_100,
        channels: 2,
    }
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
