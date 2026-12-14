//! Retained preview controls. Reading them after a WebView reload avoids a
//! silent native mute behind an apparently unmuted slider, without resetting gain.
use aede_audio::output::Gain;
use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Arc,
};
/// Retained PCM gain and independent mute; DoP never uses the PCM volume.
#[derive(Clone, Serialize)]
pub struct GainSettings {
    pub volume: f32,
    pub muted: bool,
}
pub(super) struct PreviewGain {
    pcm: Arc<Gain>,
    volume: AtomicU32,
    muted: AtomicBool,
}
impl Default for PreviewGain {
    fn default() -> Self {
        Self {
            pcm: Arc::new(Gain::default()),
            volume: AtomicU32::new(1_f32.to_bits()),
            muted: AtomicBool::new(false),
        }
    }
}
impl PreviewGain {
    pub fn pcm(&self) -> Arc<Gain> {
        self.pcm.clone()
    }
    pub fn snapshot(&self) -> GainSettings {
        GainSettings {
            volume: f32::from_bits(self.volume.load(Ordering::Acquire)),
            muted: self.muted.load(Ordering::Acquire),
        }
    }
    pub fn set_volume(&self, value: f32) {
        if !value.is_finite() {
            return;
        }
        let value = value.clamp(0., 1.);
        self.pcm.set_volume(f64::from(value));
        self.volume.store(value.to_bits(), Ordering::Release);
    }
    pub fn set_muted(&self, value: bool) {
        self.pcm.set_muted(value);
        self.muted.store(value, Ordering::Release);
    }
}
#[cfg(test)]
#[path = "../../tests/unit/playback/gain.rs"]
mod tests;
