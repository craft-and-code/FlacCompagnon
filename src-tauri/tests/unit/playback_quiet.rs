use super::confirm;
#[test]
fn obsolete_quiet_and_prior_cleanup_failure_cannot_acknowledge_silence() {
    let mut fault = Some("previous cleanup failed".to_string());
    assert!(confirm(false, &mut fault, || panic!(
        "obsolete owner must not close a successor"
    ))
    .is_err());
    assert_eq!(fault.as_deref(), Some("previous cleanup failed"));
    assert_eq!(
        confirm(true, &mut fault, || panic!(
            "failure must be acknowledged first"
        ))
        .unwrap_err(),
        "previous cleanup failed"
    );
    assert!(fault.is_none());
    assert!(confirm(true, &mut fault, || Ok(())).is_ok());
}
#[test]
fn close_failure_is_retained_until_explicit_retry_acknowledges_it() {
    let mut fault = None;
    assert_eq!(
        confirm(true, &mut fault, || Err("close failed".into())).unwrap_err(),
        "close failed"
    );
    assert_eq!(fault.as_deref(), Some("close failed"));
    assert!(confirm(true, &mut fault, || panic!(
        "do not hide pending cleanup errors"
    ))
    .is_err());
    assert!(fault.is_none());
}

#[test]
fn queued_play_rechecks_capture_ownership_before_opening_output() {
    assert_eq!(
        super::start(
            || Err("capture started after enqueue".into()),
            || -> Result<(), String> { panic!("do not open an output during microphone capture") }
        )
        .unwrap_err(),
        "capture started after enqueue"
    );
}
