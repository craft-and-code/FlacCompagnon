use super::*;
use aede_audio::output::MinimalPlayer;

#[test]
fn queued_play_cannot_become_current_after_a_later_stop() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let old_play = intent.next();
    let stop = intent.next();
    assert!(!intent.is_current(old_play));
    assert!(intent.is_current(stop));
    let newer_play = intent.next();
    assert!(!intent.is_current(old_play));
    assert!(intent.is_current(newer_play));
}

#[test]
fn an_extreme_seek_returns_an_error_without_overflowing() {
    assert!(aede_audio::output::validate_position(f64::MAX).is_err());
}
#[test]
fn a_non_finite_seek_is_rejected_before_a_decoder_or_device_opens() {
    for seconds in [f64::NAN, f64::INFINITY, -1.] {
        assert!(aede_audio::output::validate_position(seconds).is_err());
    }
}

#[test]
fn a_delayed_stop_does_not_destroy_a_newer_play_request() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let _first = intent.next();
    // Stop obtains its generation, but its sender is preempted before enqueueing.
    let delayed_stop = intent.next();
    let next = intent.next();
    let mut current = Some(("successor stream", next));
    clear_current(&mut current, &intent, delayed_stop, |_| Ok(())).unwrap();
    assert_eq!(current, Some(("successor stream", next)));
    let current_stop = intent.next();
    clear_current(&mut current, &intent, current_stop, |_| Ok(())).unwrap();
    assert!(current.is_none());
}
#[test]
fn delayed_pause_resume_and_seek_do_not_change_the_successor_stream() {
    for action in ["pause", "resume", "seek"] {
        let intent = PlaybackIntent(AtomicU64::new(0));
        let owner = intent.next();
        let next = intent.next();
        let mut current = Some((Vec::new(), next));
        let result = control_current(&mut current, &intent, owner, |player| {
            player.push(action);
            Ok(())
        });
        assert!(result.is_err(), "obsolete {action} was accepted");
        assert!(
            current.as_ref().unwrap().0.is_empty(),
            "obsolete {action} changed successor"
        );
        control_current(&mut current, &intent, next, |player| {
            player.push(action);
            Ok(())
        })
        .unwrap();
        assert_eq!(current.unwrap().0, vec![action]);
    }
}

#[test]
fn queued_controls_keep_their_owner_before_the_blocking_wait_is_scheduled() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let (sender, commands) = mpsc::channel();
    let owner = intent.next();
    enqueue_control(&sender, &intent, owner, || Cmd::Seek(owner, 12., 1, None)).unwrap();
    let next = intent.next();
    let mut current = Some((0., next));
    let Cmd::Seek(captured, seconds, revision, None) = commands.recv().unwrap() else {
        panic!("wrong queued control")
    };
    assert_eq!(captured, owner);
    assert_eq!(revision, 1);
    assert!(
        control_current(&mut current, &intent, captured, |position| {
            *position = seconds;
            Ok(())
        })
        .is_err()
    );
    assert_eq!(current, Some((0., next)));
    assert!(enqueue_control(&sender, &intent, owner, || Cmd::Pause(owner)).is_err());
    assert!(commands.try_recv().is_err());
}

#[test]
fn native_owner_replacement_after_a_real_header_stops_before_device_open() {
    let temporary = tempfile::tempdir().unwrap();
    let path = temporary.path().join("owner-retirement.wav");
    // One complete stereo PCM16 frame; no encoder dependency in the native adapter suite.
    let mut bytes = b"RIFF".to_vec();
    bytes.extend(40_u32.to_le_bytes());
    bytes.extend(b"WAVEfmt ");
    bytes.extend(16_u32.to_le_bytes());
    bytes.extend(1_u16.to_le_bytes());
    bytes.extend(2_u16.to_le_bytes());
    bytes.extend(48_000_u32.to_le_bytes());
    bytes.extend(192_000_u32.to_le_bytes());
    bytes.extend(4_u16.to_le_bytes());
    bytes.extend(16_u16.to_le_bytes());
    bytes.extend(b"data");
    bytes.extend(4_u32.to_le_bytes());
    bytes.extend(8192_i16.to_le_bytes());
    bytes.extend((-8192_i16).to_le_bytes());
    std::fs::write(&path, bytes).unwrap();
    let intent = PlaybackIntent(AtomicU64::new(0));
    let owner = intent.next();
    let checks = std::cell::Cell::new(0);
    let result = MinimalPlayer::open_admitted(&path, Arc::new(Gain::default()), || {
        checks.set(checks.get() + 1);
        if checks.get() == 2 {
            intent.next();
        }
        intent.admit(owner)
    });
    assert_eq!(
        result.err().expect("retired native preparation"),
        "Playback request was superseded."
    );
    assert_eq!(checks.get(), 2);
}

#[test]
fn stop_propagates_cleanup_failure_and_never_retires_a_successor() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let owner = intent.next();
    let mut current = Some(("native route", owner));
    let old_stop = intent.next();
    let next = intent.next();
    current.as_mut().unwrap().1 = next;
    clear_current(&mut current, &intent, old_stop, |_| {
        panic!("successor closed")
    })
    .unwrap();
    assert_eq!(current, Some(("native route", next)));
    let stop = intent.next();
    assert_eq!(
        clear_current(&mut current, &intent, stop, |_| Err(
            "DAC restoration failed".into()
        )),
        Err("DAC restoration failed".into())
    );
    assert!(current.is_none());
}
#[test]
fn dop_cannot_send_a_pcm_source_to_a_native_endpoint() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("not-dsd.wav");
    std::fs::write(&path, b"RIFFnot a DSD source").unwrap();
    #[cfg(target_os = "macos")]
    let id = "coreaudio:does-not-open";
    #[cfg(target_os = "windows")]
    let id = "wasapi:does-not-open";
    #[cfg(target_os = "linux")]
    let id = "alsa:does-not-open";
    let options: OutputSettings = serde_json::from_value(
        serde_json::json!({"mode":"dop","device_id":id,"dop_compatible":true}),
    )
    .unwrap();
    let error = session::Session::open(
        &path,
        &options,
        &mut aede_audio::loudness::ProgrammeCache::default(),
        || Ok(()),
        None,
    )
    .err()
    .expect("PCM must be refused");
    assert!(error.starts_with("Cannot start DoP:"));
    assert_eq!(std::fs::read(path).unwrap(), b"RIFFnot a DSD source");
}
