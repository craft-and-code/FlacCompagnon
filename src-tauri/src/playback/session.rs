//! One owned native transport; DoP never passes through the PCM gain path.
use super::{
    gain, gain_state,
    options::{OutputMode, OutputSettings, Transport},
};
use aede_audio::{
    dop::output::Player as DopPlayer,
    output::{MinimalPlayer, Snapshot},
};
use std::{path::Path, time::Duration};

pub(super) enum Session {
    Pcm(MinimalPlayer),
    Dop(DopPlayer),
}
impl Session {
    pub fn open(
        path: &Path,
        options: &OutputSettings,
        admit: impl Fn() -> Result<(), String>,
    ) -> Result<Self, String> {
        let prepared = super::profiles::prepare(path, options)?;
        match options.mode {
            OutputMode::Pcm => match prepared {
                Some((profile, source)) => {
                    MinimalPlayer::open_profile_admitted(path, gain(), profile, source, admit)
                        .map(Self::Pcm)
                }
                None => MinimalPlayer::open_admitted(path, gain(), admit).map(Self::Pcm),
            },
            OutputMode::Dop => {
                if let Some((profile, _)) = prepared {
                    profile.require_original_bits()?;
                }
                let device = options.dop_device()?;
                // Prepare on framed silence before publishing a new transport.
                DopPlayer::open_at_admitted_with_controls(
                    path,
                    device,
                    Duration::ZERO,
                    true,
                    true,
                    admit,
                )
                .map(Self::Dop)
                .map_err(|error| format!("Cannot start DoP: {error}"))
            }
        }
    }
    pub fn transport(&self) -> Transport {
        match self {
            Self::Pcm(_) => Transport::Pcm,
            Self::Dop(player) => {
                let info = player.info();
                Transport::Dop {
                    source_rate: info.sample_rate,
                    carrier_rate: player.output_format().carrier_rate(),
                    source_channels: info.channels,
                    duration_secs: info.samples as f64 / f64::from(info.sample_rate),
                }
            }
        }
    }
    pub fn pause(&self) {
        match self {
            Self::Pcm(player) => player.pause(),
            Self::Dop(player) => player.pause(),
        }
    }
    pub fn resume(&self) {
        match self {
            Self::Pcm(player) => player.resume(),
            Self::Dop(player) => player.resume(),
        }
    }
    pub fn apply_mute(&self) {
        if let Self::Dop(player) = self {
            player.set_muted(gain_state().muted);
        }
    }
    pub fn seek(
        &mut self,
        seconds: f64,
        admit: impl Fn() -> Result<(), String>,
    ) -> Result<(), String> {
        aede_audio::output::validate_position(seconds)?;
        match self {
            Self::Pcm(player) => player.seek_admitted(seconds, admit),
            Self::Dop(player) => {
                let info = player.info();
                let position =
                    Duration::try_from_secs_f64(seconds).map_err(|_| "Invalid audio position.")?;
                let frames = position
                    .as_nanos()
                    .saturating_mul(u128::from(info.sample_rate))
                    / 16_000_000_000;
                let frame = frames.min(u128::from(info.samples.div_ceil(16))) as u64;
                player.seek_frame_admitted(frame, admit).map(|_| ())
            }
        }
    }
    pub fn snapshot(&self) -> Snapshot {
        match self {
            Self::Pcm(player) => player.snapshot(),
            Self::Dop(player) => {
                let value = player.snapshot();
                Snapshot {
                    position_secs: value.position_samples as f64 / f64::from(value.source_rate),
                    level: 0.,
                    finished: value.completed,
                    error: value.error,
                }
            }
        }
    }
    pub fn close(self) -> Result<(), String> {
        match self {
            Self::Pcm(_) => Ok(()),
            Self::Dop(mut player) => player.close(),
        }
    }
}
