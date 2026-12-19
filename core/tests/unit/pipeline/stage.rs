use super::*;
use std::{cell::RefCell, rc::Rc};

#[test]
fn stages_reach_the_hook_of_this_thread_only_while_it_is_installed() {
    let seen = Rc::new(RefCell::new(Vec::new()));
    let sink = Rc::clone(&seen);
    with_stage_hook(
        move |stage| sink.borrow_mut().push(stage),
        || {
            enter(Stage::Probing);
            std::thread::spawn(|| enter(Stage::Decoding))
                .join()
                .unwrap();
            enter(Stage::TranscodingSearch);
        },
    );
    enter(Stage::Decoding);
    assert_eq!(*seen.borrow(), [Stage::Probing, Stage::TranscodingSearch]);
}

#[test]
fn analyzing_a_file_reports_its_stages_in_order() {
    let dir = std::env::temp_dir().join(format!("fc-stage-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("tone.wav");
    let mut wav = hound::WavWriter::create(
        &path,
        hound::WavSpec {
            channels: 2,
            sample_rate: 44_100,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .unwrap();
    for i in 0..44_100 {
        let s = ((i as f32 * 0.05).sin() * 8_000.0) as i16;
        wav.write_sample(s).unwrap();
        wav.write_sample(s).unwrap();
    }
    wav.finalize().unwrap();
    let seen = Rc::new(RefCell::new(Vec::new()));
    let sink = Rc::clone(&seen);
    with_stage_hook(
        move |stage| sink.borrow_mut().push(stage),
        || crate::analyze_file(&path, &crate::ScanOptions::default()),
    );
    let _ = std::fs::remove_dir_all(&dir);
    let seen = seen.borrow();
    assert_eq!(seen.first(), Some(&Stage::Fingerprinting));
    let at = |stage| seen.iter().position(|s| *s == stage).unwrap();
    assert!(at(Stage::Probing) < at(Stage::Decoding));
    assert!(at(Stage::Decoding) < at(Stage::TranscodingSearch));
}
