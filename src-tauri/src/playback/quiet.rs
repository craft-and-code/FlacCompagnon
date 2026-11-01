//! Confirm native cleanup before microphone acquisition; no device or framework dependency.
pub(super) fn confirm(
    current: bool,
    fault: &mut Option<String>,
    close: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    if !current {
        return Err("Playback request was superseded.".into());
    }
    if let Some(error) = fault.take() {
        return Err(error);
    }
    if let Err(error) = close() {
        *fault = Some(error.clone());
        return Err(error);
    }
    Ok(())
}
#[cfg(test)]
#[path = "../../tests/unit/playback_quiet.rs"]
mod tests;

/// Evaluate capture ownership when consuming a queued Play, not only when enqueueing it.
pub(super) fn start<T>(
    admit: impl FnOnce() -> Result<(), String>,
    open: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    admit()?;
    open()
}
