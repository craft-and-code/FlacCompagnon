use super::*;
use std::{fs, sync::mpsc, thread, time::Instant};

fn envelope(peak: f32) -> Waveform {
    Waveform {
        duration_ms: 100,
        peaks: vec![peak],
        bucket_frames: 512,
        sample_rate: 4000,
    }
}

#[test]
fn disk_hits_survive_a_new_cache_and_changed_audio_is_decoded_again() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("waveforms");
    let track = temp.path().join("a.flac");
    fs::write(&track, b"old audio").unwrap();

    let first = WaveformCache::default()
        .get(
            Some(&dir),
            &track,
            1,
            false,
            |_| true,
            |_, _| Ok(envelope(0.25)),
        )
        .unwrap();
    let hit = WaveformCache::default()
        .get(
            Some(&dir),
            &track,
            2,
            false,
            |_| true,
            |_, _| panic!("decoded on a disk hit"),
        )
        .unwrap();
    assert_eq!(hit, first);

    fs::write(&track, b"new audio with a different size").unwrap();
    let changed = WaveformCache::default()
        .get(
            Some(&dir),
            &track,
            3,
            false,
            |_| true,
            |_, _| Ok(envelope(0.75)),
        )
        .unwrap();
    assert_eq!(changed, envelope(0.75));
}

#[test]
fn corrupt_cache_and_unwritable_cache_allow_fresh_decoding() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("waveforms");
    let blocked = temp.path().join("blocked-cache");
    let track = temp.path().join("a.flac");
    fs::write(&track, b"audio").unwrap();
    fs::write(&blocked, b"this is a file").unwrap();
    fs::create_dir(&dir).unwrap();
    storage::put(&dir, &Stamp::read(&track).unwrap(), &envelope(0.25));
    let record = fs::read_dir(&dir).unwrap().next().unwrap().unwrap().path();
    fs::write(record, b"truncated").unwrap();
    for path in [&dir, &blocked] {
        let fresh = WaveformCache::default()
            .get(
                Some(path),
                &track,
                1,
                false,
                |_| true,
                |_, _| Ok(envelope(0.75)),
            )
            .unwrap();
        assert_eq!(fresh, envelope(0.75));
    }
}

#[test]
fn cache_limit_applies_only_to_waveform_records() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("waveforms");
    let track = temp.path().join("a.flac");
    fs::write(&track, b"audio").unwrap();
    fs::create_dir(&dir).unwrap();
    let unrelated = dir.join("other.json");
    fs::write(&unrelated, b"other").unwrap();
    for index in 0..130 {
        fs::write(dir.join(format!("v1-{index:016x}.json")), b"old").unwrap();
    }
    storage::put(&dir, &Stamp::read(&track).unwrap(), &envelope(0.5));
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 129);
    assert_eq!(fs::read(unrelated).unwrap(), b"other");
}

#[test]
fn an_envelope_from_audio_changed_during_decode_is_never_cached() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("waveforms");
    let track = temp.path().join("a.flac");
    fs::write(&track, b"old audio").unwrap();
    let result = WaveformCache::default().get(
        Some(&dir),
        &track,
        1,
        false,
        |_| true,
        |path, _| {
            fs::write(path, b"new audio with a different size").unwrap();
            Ok(envelope(0.25))
        },
    );
    assert_eq!(
        result.unwrap_err(),
        "Audio source changed while reading its waveform."
    );
    assert!(!dir.exists());
}

#[test]
fn a_foreground_track_reuses_its_in_flight_prefetch() {
    let temp = tempfile::tempdir().unwrap();
    let track = temp.path().join("next.flac");
    fs::write(&track, b"audio").unwrap();
    let cache = WaveformCache::default();
    let (started, running) = mpsc::channel();
    let (finish, release) = mpsc::channel();
    thread::scope(|scope| {
        let worker_cache = &cache;
        let worker_track = &track;
        let prefetch = scope.spawn(move || {
            worker_cache.get(
                None,
                worker_track,
                1,
                true,
                |_| true,
                |_, _| {
                    started.send(()).unwrap();
                    release.recv_timeout(Duration::from_secs(3)).unwrap();
                    Ok(envelope(0.5))
                },
            )
        });
        running.recv_timeout(Duration::from_secs(3)).unwrap();
        let foreground = scope.spawn(|| {
            cache.get(
                None,
                &track,
                2,
                false,
                |_| true,
                |_, _| panic!("decoded the same track twice"),
            )
        });
        let until = Instant::now() + Duration::from_secs(2);
        while cache
            .state
            .lock()
            .unwrap()
            .job
            .as_ref()
            .unwrap()
            .owner
            .load(Ordering::Relaxed)
            != 2
        {
            assert!(Instant::now() < until, "foreground must adopt the prefetch");
            thread::sleep(Duration::from_millis(5));
        }
        finish.send(()).unwrap();
        assert_eq!(prefetch.join().unwrap().unwrap(), envelope(0.5));
        assert_eq!(foreground.join().unwrap().unwrap(), envelope(0.5));
    });
}

#[test]
fn a_different_foreground_track_interrupts_the_speculative_decoder() {
    let temp = tempfile::tempdir().unwrap();
    let next = temp.path().join("next.flac");
    let chosen = temp.path().join("chosen.flac");
    fs::write(&next, b"next audio").unwrap();
    fs::write(&chosen, b"chosen audio").unwrap();
    let cache = WaveformCache::default();
    let (started, running) = mpsc::channel();
    thread::scope(|scope| {
        let prefetch = scope.spawn(|| {
            cache.get(
                None,
                &next,
                1,
                true,
                |_| true,
                |_, cancelled| {
                    started.send(()).unwrap();
                    let until = Instant::now() + Duration::from_secs(2);
                    while !cancelled() {
                        assert!(
                            Instant::now() < until,
                            "foreground must retire a different prefetch"
                        );
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err("cancelled".into())
                },
            )
        });
        running.recv_timeout(Duration::from_secs(3)).unwrap();
        let current = cache.get(None, &chosen, 2, false, |_| true, |_, _| Ok(envelope(0.7)));
        assert_eq!(prefetch.join().unwrap().unwrap_err(), "cancelled");
        assert_eq!(current.unwrap(), envelope(0.7));
    });
}
