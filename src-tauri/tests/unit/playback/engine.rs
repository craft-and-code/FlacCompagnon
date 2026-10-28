use super::*;
use std::cell::Cell;

#[test]
fn a_native_error_after_replacement_is_visible_without_an_admission_rejection() {
    for message in [
        "Cannot start DoP: native preparation failed; DAC restoration failed",
        "DAC restoration failed",
    ] {
        let intent = PlaybackIntent(AtomicU64::new(0));
        let owner = intent.next();
        let retired = Cell::new(false);
        let result: Result<(), String> = (|| {
            // The last admission check passes, then a later IPC retires this
            // request while the native call is still blocked. The native call
            // fails before reaching another admission check.
            intent.admit(owner).inspect_err(|_| retired.set(true))?;
            intent.next();
            Err(message.into())
        })();
        assert!(!retired.get());
        let error = result.unwrap_err();
        assert_eq!(
            error_event(&intent, owner, &error),
            Some("playback://cleanup-error"),
            "the retired owner's native failure must remain visible"
        );
    }
}

#[test]
fn ordinary_retirement_stays_quiet_and_current_failures_keep_their_owner() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let owner = intent.next();
    assert_eq!(
        error_event(&intent, owner, "source failed"),
        Some("playback://error")
    );
    intent.next();
    for message in [RETIRED.to_owned(), format!("Cannot start DoP: {RETIRED}")] {
        assert_eq!(error_event(&intent, owner, &message), None);
    }
    assert_eq!(
        error_event(
            &intent,
            owner,
            &format!("Cannot start DoP: {RETIRED}; DAC restoration failed")
        ),
        Some("playback://cleanup-error")
    );
}

#[test]
fn a_seek_restoration_failure_after_concurrent_play_or_stop_remains_visible() {
    for replacement in ["Play", "Stop"] {
        let intent = PlaybackIntent(AtomicU64::new(0));
        let owner = intent.next();
        let mut current = Some(("old native route", owner));
        let mut events = Vec::new();
        control_with(
            &mut current,
            &intent,
            owner,
            |route| {
                assert_eq!(*route, "old native route");
                intent.next(); // concurrent IPC while native seek/rollback is blocked
                Err("DoP seek failed; DAC restoration failed".into())
            },
            |event, failure| events.push((event.to_owned(), failure.request_id, failure.message)),
        );
        assert_eq!(
            events,
            [(
                "playback://cleanup-error".into(),
                owner,
                "DoP seek failed; DAC restoration failed".into()
            )],
            "{replacement}"
        );
    }
}

#[test]
fn superseded_controls_do_not_mutate_or_report_an_error_for_the_successor() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let old = intent.next();
    let successor = intent.next();
    let mut current = Some(("successor route", successor));
    control_with(
        &mut current,
        &intent,
        old,
        |_| panic!("obsolete seek must not touch the successor"),
        |_, _| panic!("ordinary supersession is quiet"),
    );
    assert_eq!(current.unwrap(), ("successor route", successor));
}

#[test]
fn failure_during_final_close_is_not_filtered_as_a_stale_track_error() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let owner = intent.next();
    // The owner was current when EOF was observed. Native drain/close blocks,
    // and Stop obtains a new generation before restoration returns its error.
    let close = || -> Result<(), String> {
        intent.next();
        Err("DAC restoration failed after EOF".into())
    };
    let mut events = Vec::new();
    report_failure(&intent, owner, close().unwrap_err(), |event, failure| {
        events.push((event.to_owned(), failure.request_id, failure.message));
    });
    assert_eq!(
        events,
        [(
            "playback://cleanup-error".into(),
            owner,
            "DAC restoration failed after EOF".into()
        )]
    );
}

#[test]
fn current_control_failures_keep_the_current_owner_and_are_not_cleanup_warnings() {
    let intent = PlaybackIntent(AtomicU64::new(0));
    let owner = intent.next();
    let mut current = Some(("native route", owner));
    let mut events = Vec::new();
    control_with(
        &mut current,
        &intent,
        owner,
        |_| Err("native seek failed".into()),
        |event, failure| events.push((event.to_owned(), failure.request_id, failure.message)),
    );
    assert_eq!(
        events,
        [(
            "playback://error".into(),
            owner,
            "native seek failed".into()
        )]
    );
}
