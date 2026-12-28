//! Thin Tauri adapter. IPC queues mutations synchronously; only this control
//! thread opens, replaces or closes device sessions. Audio callbacks emit no IPC.
use aede_audio::output::Gain;
use flaccompagnon_core::inspection::{Source, VerifiedSource};
use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, OnceLock,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};
#[path = "playback/engine.rs"]
mod engine;
#[path = "playback/gain.rs"]
mod gain;
#[path = "playback/quiet.rs"]
mod quiet;
pub use gain::GainSettings;
#[path = "playback/options.rs"]
mod options;
#[path = "playback/profiles.rs"]
mod profiles;
/// Validate a whole opaque DSP document without opening audio.
pub fn profile_document(text: Option<&str>) -> Result<String, String> {
    profiles::profile_document(text)
}
#[path = "playback/session.rs"]
mod session;
#[path = "playback/source.rs"]
mod source;
pub use options::{Device, OutputSettings, Transport};

enum Cmd {
    Play {
        path: PathBuf,
        options: OutputSettings,
        start_seconds: f64,
        id: u64,
        inspection_source: Option<Source>,
    },
    Stop(u64),
    Quiet(u64, mpsc::Sender<Result<(), String>>),
    Pause(u64),
    Resume(u64, Option<Source>),
    Seek(u64, f64, u32, Option<Source>),
    Muted,
    Profile(
        u64,
        Box<aede_audio::playback::PlaybackProfile>,
        mpsc::Sender<Result<bool, String>>,
    ),
}
static SENDER: OnceLock<mpsc::Sender<Cmd>> = OnceLock::new();
static REQUEST_SEQ: PlaybackIntent = PlaybackIntent(AtomicU64::new(0));
static GAIN: OnceLock<gain::PreviewGain> = OnceLock::new();
/// Prevent retired audio-owner notifications from reclaiming the OS media session.
pub(crate) fn is_current_request(owner: u64) -> bool {
    REQUEST_SEQ.is_current(owner)
}
fn gain() -> Arc<Gain> {
    native_gain().pcm()
}
const RETIRED: &str = "Playback request was superseded.";
fn native_gain() -> &'static gain::PreviewGain {
    GAIN.get_or_init(gain::PreviewGain::default)
}
/// Read retained gain without changing the current device or programme.
pub fn gain_state() -> GainSettings {
    native_gain().snapshot()
}
struct PlaybackIntent(AtomicU64);
impl PlaybackIntent {
    fn next(&self) -> u64 {
        self.0.fetch_add(1, Ordering::SeqCst).wrapping_add(1)
    }
    fn is_current(&self, id: u64) -> bool {
        self.0.load(Ordering::SeqCst) == id
    }
    fn admit(&self, id: u64) -> Result<(), String> {
        if self.is_current(id) {
            Ok(())
        } else {
            Err(RETIRED.into())
        }
    }
}
/// Exact request whose native output has been admitted; desired settings are separate.
#[derive(Clone, Serialize)]
pub struct Started {
    pub request_id: u64,
    pub transport: Transport,
}
/// Natural completion, after successful native cleanup.
#[derive(Clone, Serialize)]
pub struct Finished {
    pub request_id: u64,
}
/// PCM RMS display level. DoP has no decoded PCM meter and reports zero.
#[derive(Clone, Serialize)]
pub struct Level {
    pub evidence: Option<serde_json::Value>,
    pub request_id: u64,
    pub level: f64,
    pub feedback: Option<serde_json::Value>,
}
/// Software native handoff position, including the retained seek prefix.
#[derive(Clone, Serialize)]
pub struct Position {
    pub request_id: u64,
    pub position_secs: f64,
    /// Last seek applied to this playback request. Zero is the initial position.
    pub seek_revision: u32,
}
/// Decode/device/cleanup failures must never masquerade as natural completion.
#[derive(Clone, Serialize)]
pub struct Failure {
    pub request_id: u64,
    pub message: String,
}
const EMIT_INTERVAL: Duration = Duration::from_millis(60);
/// Initialize the serial session owner without starting playback.
pub fn init(app: AppHandle) {
    let (tx, rx) = mpsc::channel();
    if SENDER.set(tx).is_ok() {
        thread::spawn(move || engine::audio_thread(rx, app));
    }
}
fn clear_current<P>(
    current: &mut Option<(P, u64)>,
    intent: &PlaybackIntent,
    stop: u64,
    close: impl FnOnce(P) -> Result<(), String>,
) -> Result<(), String> {
    if !intent.is_current(stop) {
        return Ok(());
    }
    if let Some((player, _)) = current.take() {
        close(player)?;
    }
    Ok(())
}
fn control_current<P>(
    current: &mut Option<(P, u64)>,
    intent: &PlaybackIntent,
    owner: u64,
    work: impl FnOnce(&mut P) -> Result<(), String>,
) -> Result<(), String> {
    intent.admit(owner)?;
    match current.as_mut() {
        Some((player, id)) if *id == owner => work(player),
        Some(_) => Err(RETIRED.into()),
        None => Err("Nothing is playing.".into()),
    }
}
/// Queue a Play and return its identity immediately. Started/error events carry
/// the eventual open result, even if it arrives before the IPC acknowledgement.
pub fn request_play(
    path: PathBuf,
    options: OutputSettings,
    start_seconds: f64,
    inspection_source: Option<Source>,
) -> Result<u64, String> {
    aede_audio::output::validate_position(start_seconds)?;
    aede_audio::room_capture::admit_playback()?;
    let sender = SENDER.get().ok_or("Playback engine not started.")?;
    let id = REQUEST_SEQ.next();
    sender
        .send(Cmd::Play {
            path,
            options,
            start_seconds,
            id,
            inspection_source,
        })
        .map_err(|_| "Playback engine is not running.")?;
    Ok(id)
}
/// Apply a shared filter-only update to one still-current preview owner.
pub fn apply_profile(
    owner: u64,
    profile: aede_audio::playback::PlaybackProfile,
) -> Result<bool, String> {
    REQUEST_SEQ.admit(owner)?;
    let (send, receive) = mpsc::channel();
    request_control(owner, || Cmd::Profile(owner, Box::new(profile), send))?;
    receive
        .recv_timeout(Duration::from_secs(5))
        .map_err(|_| "DSP update acknowledgement unavailable.".to_string())?
}
/// Retire pending opens immediately; cleanup failures are reported separately.
pub fn stop() -> Result<(), String> {
    let sender = SENDER.get().ok_or("Playback engine not started.")?;
    sender
        .send(Cmd::Stop(REQUEST_SEQ.next()))
        .map_err(|_| "Playback engine is not running.".into())
}
fn enqueue_control(
    sender: &mpsc::Sender<Cmd>,
    intent: &PlaybackIntent,
    owner: u64,
    command: impl FnOnce() -> Cmd,
) -> Result<(), String> {
    intent.admit(owner)?;
    sender
        .send(command())
        .map_err(|_| "Playback engine is not running.".into())
}
fn request_control(owner: u64, command: impl FnOnce() -> Cmd) -> Result<(), String> {
    let sender = SENDER.get().ok_or("Playback engine not started.")?;
    enqueue_control(sender, &REQUEST_SEQ, owner, command)
}
/// Queue pause for the exact displayed request, before returning from IPC.
pub fn request_pause(owner: u64) -> Result<(), String> {
    request_control(owner, || Cmd::Pause(owner))
}
/// Queue resume for the exact displayed request.
pub fn request_resume(owner: u64, inspection_source: Option<Source>) -> Result<(), String> {
    request_control(owner, || Cmd::Resume(owner, inspection_source))
}
/// Validate seconds and queue a seek for the exact displayed request.
pub fn request_seek(
    owner: u64,
    seconds: f64,
    revision: u32,
    inspection_source: Option<Source>,
) -> Result<(), String> {
    aede_audio::output::validate_position(seconds)?;
    if revision == 0 {
        return Err("Seek revision must be positive.".into());
    }
    request_control(owner, || {
        Cmd::Seek(owner, seconds, revision, inspection_source)
    })
}
/// PCM volume is retained for PCM only; it never changes a DoP carrier.
pub fn set_volume(volume: f32) {
    native_gain().set_volume(volume);
}
/// DoP mute emits framed DSD silence, retaining the independent PCM volume.
pub fn set_muted(muted: bool) -> Result<(), String> {
    native_gain().set_muted(muted);
    SENDER
        .get()
        .ok_or("Playback engine not started.")?
        .send(Cmd::Muted)
        .map_err(|_| "Playback engine is not running.".into())
}
/// Enumerate endpoints without opening or claiming a device's DoP capability.
pub fn devices() -> Result<Vec<Device>, String> {
    options::devices()
}
#[cfg(test)]
#[path = "../tests/unit/playback/fixtures.rs"]
pub(crate) mod fixtures;
#[cfg(test)]
#[path = "../tests/unit/playback.rs"]
mod tests;

/// Wait for confirmed output cleanup before emitting a measurement signal.
pub fn stop_for_measurement() -> Result<(), String> {
    let Some(sender) = SENDER.get() else {
        return Ok(());
    };
    let (send, receive) = mpsc::channel();
    sender
        .send(Cmd::Quiet(REQUEST_SEQ.next(), send))
        .map_err(|_| "Playback engine is not running.".to_string())?;
    receive
        .recv_timeout(Duration::from_secs(5))
        .map_err(|_| "Music stop was not acknowledged.".to_string())?
}
