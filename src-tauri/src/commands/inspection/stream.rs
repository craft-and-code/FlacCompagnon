//! One ordered stream for the opening pass, subsequent transforms and PNG exports.
use super::{selected, sessions::Session};
use flaccompagnon_core::{
    inspection::{PreviewEvent, PreviewSink},
    spectrogram::{Aggregation, AnalysisOptions, Channels, Window},
};
use tauri::ipc::{Channel, InvokeResponseBody, Response};

const FAST_FFT: usize = 2048;

fn options(fft: usize, window: Window, channels: Channels, fast: bool) -> AnalysisOptions {
    AnalysisOptions {
        width: 800,
        height: (fft / 2 + 1) as u32,
        window,
        channels,
        fft_size: Some(fft),
        hop_size: Some(if fast { fft } else { fft / 2 }),
        aggregation: Aggregation::MeanPower,
        ..Default::default()
    }
}

pub(super) fn opening_options(fast: bool) -> AnalysisOptions {
    options(
        if fast { FAST_FFT } else { 4096 },
        Window::Hann,
        Channels::MeanPower,
        fast,
    )
}

/// Clear the previous plot and identify the current export file.
pub(crate) fn export_file(channel: &Channel, name: &str, unavailable: bool) {
    let message = serde_json::json!({"file": name, "unavailable": unavailable});
    let _ = channel.send(InvokeResponseBody::Json(message.to_string()));
}

/// Reset the visible file before an export tries to open it, even if it is missing.
pub(crate) fn for_file<'a>(
    channel: Option<&'a Channel>,
    name: &str,
    dimensions: (u32, u32),
) -> impl Fn(PreviewEvent<'_>) + Sync + 'a {
    if let Some(channel) = channel {
        export_file(channel, name, false);
    }
    move |event| {
        if let Some(channel) = channel {
            send(channel, dimensions, event);
        }
    }
}

/// Send dimensions, then little-endian first-column indices and column-major powers.
pub(crate) fn send(channel: &Channel, (width, height): (u32, u32), event: PreviewEvent<'_>) {
    let body = match event {
        PreviewEvent::Started(info) => InvokeResponseBody::Json(
            serde_json::json!({
                "sampleRate": info.sample_rate, "frames": info.frames, "width": width, "height": height
            }).to_string(),
        ),
        PreviewEvent::Columns { first, powers } => {
            let mut bytes = Vec::with_capacity(4 + std::mem::size_of_val(powers));
            bytes.extend_from_slice(&first.to_le_bytes());
            for power in powers {
                bytes.extend_from_slice(&power.to_le_bytes());
            }
            InvokeResponseBody::Raw(bytes)
        }
    };
    let _ = channel.send(body);
}

pub(super) fn ready(channel: &Channel) {
    let _ = channel.send(InvokeResponseBody::Json(r#"{"ready":true}"#.into()));
}

/// Spectral parameters independent of display palette and vertical scaling.
#[derive(serde::Deserialize)]
pub struct Transform {
    start: f64,
    end: f64,
    channel: String,
    fft: usize,
    window: String,
}

pub(super) fn transform(
    session: Session,
    request: Transform,
    preview: Option<Channel>,
    fast: bool,
) -> Result<Response, String> {
    let fft = request.fft;
    if !(256..=16384).contains(&fft) || !fft.is_power_of_two() || (fast && fft != FAST_FFT) {
        return Err("Invalid FFT size".into());
    }
    let window = match request.window.as_str() {
        "Hann" => Window::Hann,
        "Hamming" => Window::Hamming,
        "Blackman-Harris" => Window::BlackmanHarris,
        _ => return Err("Unknown window".into()),
    };
    let channels = selected(&request.channel)?.map_or(Channels::MeanPower, Channels::Single);
    let options = options(fft, window, channels, fast);
    let dimensions = (options.width, options.height);
    let sink = |event: PreviewEvent<'_>| {
        if let Some(channel) = &preview {
            send(channel, dimensions, event);
        }
    };
    let result = session
        .source()?
        .spectrum_with_preview(
            request.start,
            request.end,
            options,
            preview.as_ref().map(|_| &sink as PreviewSink<'_>),
            &|| session.stale(),
        )
        .map_err(|e| e.to_string())?;
    if let Some(channel) = preview {
        ready(&channel);
        return Ok(Response::new(Vec::<u8>::new()));
    }
    // A client that lost a stream can retry without a channel.
    let width = dimensions.0 as usize;
    let mut bytes = Vec::with_capacity(std::mem::size_of_val(result.power_rows()));
    for col in 0..width {
        for power in result.power_rows().iter().skip(col).step_by(width) {
            bytes.extend_from_slice(&power.to_le_bytes());
        }
    }
    Ok(Response::new(bytes))
}
