//! Serial native ownership and event delivery, outside the device callbacks.
use super::session::Session;
use super::*;
use std::cell::Cell;
fn close(current: &mut Option<(Session, u64)>) -> Result<(), String> {
    match current.take() {
        Some((player, _)) => player.close(),
        None => Ok(()),
    }
}
fn fail(app: &AppHandle, owner: u64, message: String) {
    let _ = app.emit(
        "playback://error",
        Failure {
            request_id: owner,
            message,
        },
    );
}
fn warning(app: &AppHandle, owner: u64, message: String) {
    let _ = app.emit(
        "playback://cleanup-error",
        Failure {
            request_id: owner,
            message,
        },
    );
}
fn cleanup(app: &AppHandle, current: &mut Option<(Session, u64)>) -> Option<String> {
    let owner = current.as_ref().map(|(_, id)| *id).unwrap_or(0);
    close(current)
        .err()
        .inspect(|message| warning(app, owner, message.clone()))
}
fn control(
    current: &mut Option<(Session, u64)>,
    app: &AppHandle,
    owner: u64,
    work: impl FnOnce(&mut Session) -> Result<(), String>,
) {
    match control_current(current, &REQUEST_SEQ, owner, work) {
        Err(message) if REQUEST_SEQ.is_current(owner) => fail(app, owner, message),
        _ => {}
    }
}
pub(super) fn audio_thread(rx: mpsc::Receiver<Cmd>, app: AppHandle) {
    let mut current: Option<(Session, u64)> = None;
    let mut last_emit = Instant::now();
    let mut cleanup_fault: Option<String> = None;
    loop {
        match rx.recv_timeout(EMIT_INTERVAL) {
            Ok(Cmd::Stop(stop)) => {
                let owner = current.as_ref().map(|(_, id)| *id).unwrap_or(0);
                if let Err(message) =
                    clear_current(&mut current, &REQUEST_SEQ, stop, Session::close)
                {
                    warning(&app, owner, message.clone());
                    cleanup_fault = Some(message);
                }
            }
            Ok(Cmd::Muted) => {
                if let Some((player, _)) = &current {
                    player.apply_mute();
                }
            }
            Ok(Cmd::Pause(owner)) => control(&mut current, &app, owner, |p| {
                p.pause();
                Ok(())
            }),
            Ok(Cmd::Resume(owner)) => control(&mut current, &app, owner, |p| {
                p.resume();
                Ok(())
            }),
            Ok(Cmd::Seek(owner, seconds)) => control(&mut current, &app, owner, |p| {
                p.seek(seconds, || REQUEST_SEQ.admit(owner))
            }),
            Ok(Cmd::Play(path, options, id)) => {
                if !REQUEST_SEQ.is_current(id) {
                    continue;
                }
                let retired = Cell::new(false);
                let result = (|| {
                    if let Some(error) = cleanup_fault.take() {
                        return Err(error);
                    }
                    close(&mut current)?;
                    let player = Session::open(&path, &options, || {
                        REQUEST_SEQ.admit(id).inspect_err(|_| retired.set(true))
                    })?;
                    if let Err(message) = REQUEST_SEQ.admit(id) {
                        if let Err(error) = player.close() {
                            warning(&app, id, error);
                        }
                        return Err(message);
                    }
                    player.apply_mute();
                    let transport = player.transport();
                    let _ = app.emit(
                        "playback://started",
                        Started {
                            request_id: id,
                            transport,
                        },
                    );
                    player.resume();
                    current = Some((player, id));
                    Ok(())
                })();
                if let Err(message) = result {
                    if REQUEST_SEQ.is_current(id) {
                        fail(&app, id, message);
                    } else if retired.get()
                        && message != RETIRED
                        && message != format!("Cannot start DoP: {RETIRED}")
                    {
                        // A normal retirement is quiet; a combined restoration
                        // failure from the held native open must remain visible.
                        warning(&app, id, message);
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        if last_emit.elapsed() < EMIT_INTERVAL {
            continue;
        }
        last_emit = Instant::now();
        if let Some((player, id)) = &current {
            let owner = *id;
            if !REQUEST_SEQ.is_current(owner) {
                cleanup_fault = cleanup(&app, &mut current);
                continue;
            }
            let snapshot = player.snapshot();
            let _ = app.emit(
                "playback://level",
                Level {
                    request_id: owner,
                    level: snapshot.level,
                },
            );
            let _ = app.emit(
                "playback://position",
                Position {
                    request_id: owner,
                    position_secs: snapshot.position_secs,
                },
            );
            if let Some(mut message) = snapshot.error {
                if let Err(error) = close(&mut current) {
                    message.push_str(&format!("; {error}"));
                }
                fail(&app, owner, message);
            } else if snapshot.finished {
                match close(&mut current) {
                    Ok(()) => {
                        let _ = app.emit("playback://finished", Finished { request_id: owner });
                    }
                    Err(message) => fail(&app, owner, message),
                }
            }
        }
    }
    let _ = cleanup(&app, &mut current);
}
