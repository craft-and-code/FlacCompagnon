//! Explicit desired output and observations from an opened native session.
use serde::{Deserialize, Serialize};

/// Preview mode; DoP never silently falls back to converted PCM.
#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum OutputMode {
    #[default]
    Pcm,
    Dop,
    Integer,
}
/// Settings captured for one Play. Device IDs do not establish DoP support.
#[derive(Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct OutputSettings {
    pub mode: OutputMode,
    pub device_id: Option<String>,
    pub dop_compatible: bool,
    /// Opaque shared Aède profile, validated once by the common adapter.
    pub profile_json: Option<String>,
    /// Frozen playback selection used as the complete album measurement programme.
    pub album_reports: Vec<serde_json::Value>,
    #[serde(default)]
    pub album_programme: Vec<std::path::PathBuf>,
    /// Current analysis evidence belongs to the source owner, never to the DSP profile.
    pub analysis: Option<Box<super::profiles::PreviewAnalysis>>,
}
impl OutputSettings {
    pub(super) fn integer_device(&self) -> Result<&str, String> {
        self.device_id
            .as_deref()
            .filter(|s| {
                s.starts_with("coreaudio:")
                    && s.len() > 10
                    && s.len() <= 4096
                    && s.trim() == *s
                    && !s.chars().any(char::is_control)
            })
            .ok_or_else(|| "Select an explicit macOS integer PCM output.".into())
    }
    pub(super) fn dop_device(&self) -> Result<&str, String> {
        if !self.dop_compatible {
            return Err("Confirm that the selected DAC supports DoP before playback.".into());
        }
        self.device_id
            .as_deref()
            .filter(|id| {
                !id.is_empty()
                    && id.len() <= 4096
                    && id.trim() == *id
                    && !id.chars().any(char::is_control)
            })
            .ok_or_else(|| "Select an explicit DoP-compatible DAC before playback.".into())
    }
}
/// Actual transport, emitted only after the native player has opened.
#[derive(Clone, Serialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
pub enum Transport {
    Pcm {
        source_rate: u32,
        output_rate: u32,
    },
    Integer {
        source_rate: u32,
        source_bits: u32,
        source_channels: u16,
        duration_secs: Option<f64>,
    },
    Dop {
        source_rate: u32,
        carrier_rate: u32,
        source_channels: usize,
        duration_secs: f64,
    },
}
/// Native endpoint inventory; presence alone does not certify DoP capability.
#[derive(Clone, Serialize)]
pub struct Device {
    pub id: String,
    pub name: String,
}
pub(super) fn devices() -> Result<Vec<Device>, String> {
    aede_audio::dop::output::devices().map(|devices| {
        devices
            .into_iter()
            .map(|(id, name)| Device { id, name })
            .collect()
    })
}

#[cfg(test)]
#[path = "../../tests/unit/playback/options.rs"]
mod tests;
