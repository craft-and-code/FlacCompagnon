//! Compile the real thin preview adapter without a Tauri application build.
extern crate self as tauri;
#[derive(Clone)]
pub struct AppHandle;
pub trait Emitter {
    fn emit<S: serde::Serialize + Clone>(&self, _event: &str, _payload: S) -> Result<(), String> {
        Ok(())
    }
}
impl Emitter for AppHandle {}
// The portable adapter suite replaces OS publication just as it replaces Tauri;
// platform registration has separate native acceptance.
mod media_controls {
    pub enum State {
        Stopped,
        Paused,
        Playing,
    }
    pub fn publish(_app: &crate::AppHandle, _owner: u64, _state: State, _title: Option<String>) {}
}
#[allow(dead_code)]
#[path = "../../src-tauri/src/playback.rs"]
mod playback;
