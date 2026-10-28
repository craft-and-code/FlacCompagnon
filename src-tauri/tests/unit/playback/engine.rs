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
            open_error_event(&intent, owner, &error),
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
        open_error_event(&intent, owner, "source failed"),
        Some("playback://error")
    );
    intent.next();
    for message in [RETIRED.to_owned(), format!("Cannot start DoP: {RETIRED}")] {
        assert_eq!(open_error_event(&intent, owner, &message), None);
    }
    assert_eq!(
        open_error_event(
            &intent,
            owner,
            &format!("Cannot start DoP: {RETIRED}; DAC restoration failed")
        ),
        Some("playback://cleanup-error")
    );
}
