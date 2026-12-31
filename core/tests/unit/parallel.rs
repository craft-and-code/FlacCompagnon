use super::*;
use std::sync::Barrier;

#[test]
fn full_batches_never_multiply_threads_by_the_number_of_offsets() {
    for threads in [1, 2, 8, 10, 11, 12] {
        let pool = AnalysisPool::new(threads, threads);
        let ready = Barrier::new(threads);
        let finished = Barrier::new(threads);
        let items: Vec<_> = (0..threads).collect();
        let results = pool.map_completed(
            &items,
            || false,
            |&i| {
                ready.wait();
                let chunks = sweep(512, &|| false, |n| 0..n, |offset| Some(i + offset));
                finished.wait();
                chunks
            },
            |_, _| {},
        );
        assert_eq!(
            results,
            items.into_iter().map(|i| vec![i]).collect::<Vec<_>>()
        );
        assert_eq!(pool.state().busy, 0);
    }
}

#[test]
fn single_file_reclaims_idle_helpers_and_preserves_alignment_order() {
    let pool = AnalysisPool::new(4, 3);
    let sweep_jobs = || sweep(20, &|| false, |n| 0..n, Some).unwrap();
    let actual = pool.map_completed(
        &[0],
        || false,
        |_| {
            let before = sweep_jobs();
            let audio = pool.playback();
            let during = sweep_jobs();
            drop(audio);
            Some((before, during, sweep_jobs()))
        },
        |_, _| {},
    );
    assert_eq!(
        actual,
        [(vec![0, 1, 2, 3], vec![0, 1, 2], vec![0, 1, 2, 3])]
    );
}

#[test]
fn playback_reduces_running_work_before_the_next_sweep_and_wakes_it_on_pause() {
    let pool = AnalysisPool::new(2, 1);
    let started = Barrier::new(3);
    let proceed = Barrier::new(3);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let mut jobs = Vec::new();
        for _ in 0..2 {
            jobs.push(scope.spawn(|| {
                pool.run(&|| false, || {
                    started.wait();
                    proceed.wait();
                    let row = sweep(32, &|| false, |n| 0..n, Some).unwrap();
                    tx.send(row.len()).unwrap();
                    // Keep the first slot busy until playback has paused.
                    let mut state = pool.state();
                    while state.playing != 0 {
                        state = pool.0.changed.wait(state).unwrap();
                    }
                })
            }));
        }
        started.wait();
        let audio = pool.playback();
        proceed.wait();
        let received = rx.recv_timeout(std::time::Duration::from_secs(5));
        drop(audio);
        assert_eq!(received.unwrap(), 1);
        for job in jobs {
            job.join().unwrap();
        }
        assert!(rx.try_recv().is_ok());
    });
    assert_eq!(pool.state().busy, 0);
}

#[test]
fn stacked_playback_guards_and_small_machines_always_leave_a_worker() {
    for cores in [1, 2, 3, 4, 12] {
        let pool = AnalysisPool::adaptive(cores);
        let idle = pool.workers(64);
        let first = pool.playback();
        let second = pool.playback();
        let playing = pool.workers(64);
        assert_eq!(idle, cores);
        assert_eq!(playing, (cores - 1).max(1));
        drop(first);
        assert_eq!(pool.workers(64), playing);
        drop(second);
        assert_eq!(pool.workers(64), idle);
        assert_eq!(pool.workers(0), 0);
    }
}

#[test]
fn interrupted_and_nested_work_cannot_leak_or_double_book_the_only_slot() {
    let pool = AnalysisPool::new(1, 1);
    let values = pool.map_completed(
        &[1, 2, 3],
        || false,
        |&i| {
            let nested = pool.map_completed(&[i], || false, |&j| Some(j), |_, _| {});
            (i != 2).then_some(nested)
        },
        |_, _| {},
    );
    assert_eq!(values, [vec![1], vec![3]]);
    assert_eq!(pool.state().busy, 0);
}

#[test]
fn panicking_helpers_propagate_the_fault_and_release_every_slot() {
    let pool = AnalysisPool::new(3, 2);
    let failed = std::panic::catch_unwind(|| {
        pool.run(&|| false, || {
            sweep(
                3,
                &|| false,
                |n| 0..n,
                |i| {
                    assert_ne!(i, 1);
                    Some(i)
                },
            )
        });
    });
    assert!(failed.is_err());
    assert_eq!(pool.state().busy, 0);
    assert!(CURRENT.with(|slot| slot.borrow().is_none()));
}

#[test]
fn cancelling_a_queued_batch_does_not_wait_for_an_unrelated_file() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let pool = AnalysisPool::new(1, 1);
    let occupied = pool.helpers(1);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let job = scope.spawn(|| {
            let polls = AtomicUsize::new(0);
            let result: Vec<usize> = pool.map_completed(
                &[1],
                || {
                    // A cancellation callback may itself query the dashboard.
                    assert_eq!(pool.thread_limit(), 1);
                    polls.fetch_add(1, Ordering::SeqCst) != 0
                },
                |_| panic!("cancelled file started"),
                |_, _| panic!("cancelled file reported progress"),
            );
            tx.send(result).unwrap();
        });
        let result = rx.recv_timeout(std::time::Duration::from_secs(2));
        drop(occupied);
        job.join().unwrap();
        assert_eq!(result.unwrap(), Vec::<usize>::new());
    });
}

#[test]
fn a_search_helper_reuses_its_slot_if_it_reenters_the_analysis_engine() {
    let (tx, rx) = std::sync::mpsc::channel();
    let job = std::thread::spawn(move || {
        let pool = AnalysisPool::new(2, 2);
        let rows = pool.map_completed(
            &[0],
            || false,
            |_| {
                sweep(
                    2,
                    &|| false,
                    |workers| 0..workers,
                    |i| Some(pool.map_completed(&[i], || false, |&i| Some(i), |_, _| {})),
                )
            },
            |_, _| {},
        );
        tx.send(rows).unwrap();
    });
    let rows = rx.recv_timeout(std::time::Duration::from_secs(3)).unwrap();
    job.join().unwrap();
    assert_eq!(rows, [vec![vec![0], vec![1]]]);
}

#[test]
fn cancelling_a_sweep_waiting_for_audio_headroom_returns_its_slot_once() {
    let pool = AnalysisPool::new(2, 1);
    let unrelated = pool.helpers(1);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        let job = scope.spawn(|| {
            pool.run(&|| false, || {
                let _audio = pool.playback();
                let result = sweep(4, &|| true, |n| 0..n, Some);
                tx.send(result).unwrap();
            })
        });
        let result = rx.recv_timeout(std::time::Duration::from_secs(2));
        drop(unrelated);
        job.join().unwrap();
        assert_eq!(result.unwrap(), None);
    });
    assert_eq!(pool.state().busy, 0);
    assert_eq!(pool.thread_limit(), 2);
}
