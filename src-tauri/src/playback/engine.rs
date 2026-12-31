//! Serial native ownership and event delivery, outside the device callbacks.
use super::session::Session;
use super::source::{admit_inspection_source, check_playback_source, PlaybackRevision};
use super::*;
use crate::media_controls::{self, State};
use flaccompagnon_core::parallel::ANALYSIS;

fn publish_transport(app: &AppHandle, owner: u64, transport: Transport) {
    let _ = app.emit(
        "playback://started",
        Started {
            request_id: owner,
            transport,
        },
    );
}
fn close(current: &mut Option<(Session, u64)>) -> Result<(), String> {
    match current.take() {
        Some((player, _)) => player.close(),
        None => Ok(()),
    }
}
fn fail(app: &AppHandle, owner: u64, message: String) {
    media_controls::publish(app, owner, State::Stopped, None);
    report_failure(&REQUEST_SEQ, owner, message, |event, failure| {
        let _ = app.emit(event, failure);
    });
}
fn report_failure(
    intent: &PlaybackIntent,
    owner: u64,
    message: String,
    report: impl FnOnce(&str, Failure),
) {
    if let Some(event) = error_event(intent, owner, &message) {
        report(
            event,
            Failure {
                request_id: owner,
                message,
            },
        );
    }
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
    media_controls::publish(app, owner, State::Stopped, None);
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
    control_with(current, &REQUEST_SEQ, owner, work, |event, failure| {
        let _ = app.emit(event, failure);
    });
}
fn control_with<P>(
    current: &mut Option<(P, u64)>,
    intent: &PlaybackIntent,
    owner: u64,
    work: impl FnOnce(&mut P) -> Result<(), String>,
    report: impl FnOnce(&str, Failure),
) {
    if let Err(message) = control_current(current, intent, owner, work) {
        report_failure(intent, owner, message, report);
    }
}
pub(super) fn audio_thread(rx: mpsc::Receiver<Cmd>, app: AppHandle) {
    let mut current: Option<(Session, u64)> = None;
    let mut headroom = None;
    let mut playback_revision = PlaybackRevision::default();
    let mut measurements = aede_audio::loudness::ProgrammeCache::default();
    let mut last_emit = Instant::now();
    let mut seek_revision = 0;
    let mut cleanup_fault: Option<String> = None;
    loop {
        // Every close path, including errors and natural completion, clears current.
        if current.is_none() {
            headroom = None;
        }
        match rx.recv_timeout(EMIT_INTERVAL) {
            Ok(Cmd::Quiet(stop, reply)) => {
                media_controls::publish(&app, stop, State::Stopped, None);
                let result =
                    quiet::confirm(REQUEST_SEQ.is_current(stop), &mut cleanup_fault, || {
                        clear_current(&mut current, &REQUEST_SEQ, stop, Session::close)
                    });
                let _ = reply.send(result);
            }
            Ok(Cmd::Stop(stop)) => {
                media_controls::publish(&app, stop, State::Stopped, None);
                let owner = current.as_ref().map(|(_, id)| *id).unwrap_or(0);
                if let Err(message) =
                    clear_current(&mut current, &REQUEST_SEQ, stop, Session::close)
                {
                    warning(&app, owner, message.clone());
                    cleanup_fault = Some(message);
                }
            }
            Ok(Cmd::Profile(owner, profile, reply)) => {
                let mut applied = false;
                let result = control_current(&mut current, &REQUEST_SEQ, owner, |session| {
                    applied = session.apply_profile(*profile)?;
                    Ok(())
                })
                .map(|()| applied);
                if reply.send(result).is_err() {
                    warning(
                        &app,
                        owner,
                        "DSP update acknowledgement was retired.".into(),
                    );
                }
            }
            Ok(Cmd::Muted) => {
                if let Some((player, _)) = &current {
                    player.apply_mute();
                }
            }
            Ok(Cmd::Pause(owner)) => control(&mut current, &app, owner, |p| {
                p.pause();
                headroom = None;
                media_controls::publish(&app, owner, State::Paused, None);
                Ok(())
            }),
            Ok(Cmd::Resume(owner, inspection_source)) => control(&mut current, &app, owner, |p| {
                let source = playback_revision.admit_control(
                    &REQUEST_SEQ,
                    owner,
                    inspection_source.as_ref(),
                )?;
                check_playback_source(owner, source.as_ref())?;
                headroom.get_or_insert_with(|| ANALYSIS.playback());
                p.resume();
                playback_revision.retain(owner, inspection_source);
                media_controls::publish(&app, owner, State::Playing, None);
                Ok(())
            }),
            Ok(Cmd::Seek(owner, seconds, revision, inspection_source)) => {
                control(&mut current, &app, owner, |p| {
                    if revision <= seek_revision {
                        return Ok(());
                    }
                    let source = playback_revision.admit_control(
                        &REQUEST_SEQ,
                        owner,
                        inspection_source.as_ref(),
                    )?;
                    p.seek(seconds, || check_playback_source(owner, source.as_ref()))?;
                    playback_revision.retain(owner, inspection_source);
                    seek_revision = revision;
                    // PCM seek reopens the stream and can negotiate a different device rate.
                    if matches!(p, Session::Pcm { .. }) && REQUEST_SEQ.is_current(owner) {
                        publish_transport(&app, owner, p.transport());
                    }
                    Ok(())
                })
            }
            Ok(Cmd::Play {
                path,
                options,
                start_seconds,
                id,
                inspection_source,
            }) => {
                if !REQUEST_SEQ.is_current(id) {
                    continue;
                }
                let result = quiet::start(aede_audio::room_capture::admit_playback, || {
                    if let Some(error) = cleanup_fault.take() {
                        return Err(error);
                    }
                    close(&mut current)?;
                    headroom.get_or_insert_with(|| ANALYSIS.playback());
                    let source =
                        admit_inspection_source(&REQUEST_SEQ, id, inspection_source.as_ref())?;
                    let mut player = Session::open(
                        &path,
                        &options,
                        &mut measurements,
                        move || REQUEST_SEQ.admit(id),
                        source.clone(),
                    )?;
                    // Set the cue before publishing and resuming the PCM/DoP transport.
                    let positioned = (|| {
                        if start_seconds > 0.0 {
                            player.seek(start_seconds, || {
                                check_playback_source(id, source.as_ref())
                            })?;
                        }
                        check_playback_source(id, source.as_ref())
                    })();
                    if let Err(message) = positioned {
                        if let Err(error) = player.close() {
                            warning(&app, id, error);
                        }
                        return Err(message);
                    }
                    player.apply_mute();
                    publish_transport(&app, id, player.transport());
                    player.resume();
                    media_controls::publish(
                        &app,
                        id,
                        State::Playing,
                        path.file_stem()
                            .map(|name| name.to_string_lossy().into_owned()),
                    );
                    current = Some((player, id));
                    playback_revision.bind(id, path, inspection_source);
                    seek_revision = 0;
                    Ok(())
                });
                if let Err(message) = result {
                    fail(&app, id, message);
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
                    evidence: player.evidence(),
                    request_id: owner,
                    level: snapshot.level,
                    feedback: player
                        .dsp_diagnostics()
                        .as_ref()
                        .map(aede_audio::playback::diagnostics_json),
                },
            );
            let _ = app.emit(
                "playback://position",
                Position {
                    request_id: owner,
                    position_secs: snapshot.position_secs,
                    seek_revision,
                },
            );
            if let Some(mut message) = snapshot.error {
                if let Err(error) = close(&mut current) {
                    message.push_str(&format!("; {error}"));
                }
                fail(&app, owner, message);
            } else if snapshot.finished {
                media_controls::publish(&app, owner, State::Stopped, None);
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

/// Select the event without allowing an obsolete owner's failure to replace
/// the successor's playback status.
fn error_event(intent: &PlaybackIntent, owner: u64, message: &str) -> Option<&'static str> {
    if intent.is_current(owner) {
        Some("playback://error")
    } else if message != RETIRED && message != format!("Cannot start DoP: {RETIRED}") {
        Some("playback://cleanup-error")
    } else {
        None
    }
}

#[cfg(test)]
#[path = "../../tests/unit/playback/engine.rs"]
mod tests;
