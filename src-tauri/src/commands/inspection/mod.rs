//! One cancellable track at a time. A stale decode can never replace a newer track.
pub mod images;
mod sessions;

pub use sessions::Inspection;

use flaccompagnon_core::{
    inspection::{Envelope, LoudnessPoint, OpenStage, Overview, PreviewEvent, PreviewSink, Source},
    is_supported_audio,
    spectrogram::{self, Aggregation, AnalysisOptions, Channels, Window},
};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{
    async_runtime::spawn_blocking,
    ipc::{Channel, InvokeResponseBody, Response},
    State,
};

/// Release the decoded samples without affecting native playback.
#[tauri::command]
pub fn close_inspection(state: State<'_, Inspection>, id: u64) -> Result<(), String> {
    state.close(id)
}

/// Open a signal independently from its report, which may remain useful offline.
/// Columns of the Fast preview, the full track at this width.
const PREVIEW_WIDTH: u32 = 800;
/// Fast preview transform: no window overlap, one 2048-point FFT per hop.
const PREVIEW_FFT: usize = 2048;
/// The least time between two decoding progress messages.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);

/// Audio overview and existing PNGs in display order. A missing list means discovery failed.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedInspection {
    #[serde(flatten)]
    overview: Overview,
    saved_views: Option<Vec<String>>,
    fast_preview: bool,
}

/// Decode and verify a track once. With `fast`, the same pass also computes
/// the whole-track spectrogram when there are no saved views, streaming
/// its finished columns to `preview`:
/// first `{sampleRate, frames, width, height}` as JSON, then binary messages
/// of a little-endian `u32` first column followed by `f32` powers. Only
/// `{ready: true}` confirms the latest attempt, which may have been retried.
/// In both modes `preview` also hears where opening stands, as JSON with a `stage`
/// (`hashing`, `decoding` with `done` and `total` frames, `measuring`).
#[tauri::command]
pub async fn open_inspection(
    state: State<'_, Inspection>,
    id: u64,
    path: PathBuf,
    prefix: String,
    fast: bool,
    preview: Channel,
) -> Result<OpenedInspection, String> {
    if !is_supported_audio(&path) || !path.is_absolute() {
        return Err("Expected an audio file".into());
    }
    let (session, cached) = state.begin(id, path)?;
    let completion = preview.clone();
    let (opened, saved_views, fast_preview) = spawn_blocking(move || {
        let (saved_views, fast_preview) = images::opening_views(&session.path, &prefix, fast);
        let reused = if fast_preview {
            None
        } else {
            session.reuse(cached)
        };
        if let Some(opened) = reused {
            return Ok((opened, saved_views, false));
        }
        let decoder = spectrogram::requires_dsd_decoder(&session.path)
            .then(crate::ffmpeg::resolve_ffmpeg)
            .flatten();
        let options = AnalysisOptions {
            width: PREVIEW_WIDTH,
            height: (PREVIEW_FFT / 2 + 1) as u32,
            window: Window::Hann,
            channels: Channels::MeanPower,
            fft_size: Some(PREVIEW_FFT),
            hop_size: Some(PREVIEW_FFT),
            aggregation: Aggregation::MeanPower,
            ..Default::default()
        };
        let sink = |event: PreviewEvent<'_>| {
            let body = match event {
                PreviewEvent::Started(info) => InvokeResponseBody::Json(
                    serde_json::json!({
                        "sampleRate": info.sample_rate,
                        "frames": info.frames,
                        "width": PREVIEW_WIDTH,
                        "height": PREVIEW_FFT / 2 + 1,
                    })
                    .to_string(),
                ),
                PreviewEvent::Columns { first, powers } => {
                    let mut bytes = Vec::with_capacity(4 + powers.len() * 4);
                    bytes.extend_from_slice(&first.to_le_bytes());
                    for power in powers {
                        bytes.extend_from_slice(&power.to_le_bytes());
                    }
                    InvokeResponseBody::Raw(bytes)
                }
            };
            // A closed window only means nobody is watching any more.
            let _ = preview.send(body);
        };
        // Hashing and decoding report hundreds of steps; ten a second keep
        // the status line moving without flooding the webview. Each stage's
        // first report (done = 0) always goes through.
        let last_step = Mutex::new(None::<Instant>);
        let progress = |stage: OpenStage| {
            let (name, done, total) = match stage {
                OpenStage::Measuring => {
                    let json = serde_json::json!({ "stage": "measuring" });
                    let _ = preview.send(InvokeResponseBody::Json(json.to_string()));
                    return;
                }
                OpenStage::Hashing { done, total } => ("hashing", done, total),
                OpenStage::Decoding { done, total } => ("decoding", done, total),
            };
            {
                let Ok(mut last) = last_step.lock() else {
                    return;
                };
                if done > 0 && last.is_some_and(|at| at.elapsed() < PROGRESS_EVERY) {
                    return;
                }
                *last = Some(Instant::now());
            }
            let json = serde_json::json!({ "stage": name, "done": done, "total": total });
            let _ = preview.send(InvokeResponseBody::Json(json.to_string()));
        };
        let preview = fast_preview.then_some((&options, &sink as PreviewSink<'_>));
        Source::open_with_preview(&session.path, decoder, preview, &progress, &|| {
            session.stale()
        })
        .map(|(source, overview, _)| ((Arc::new(source), overview), saved_views, fast_preview))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let overview = state.publish(id, opened)?;
    if fast_preview {
        let _ = completion.send(InvokeResponseBody::Json(r#"{"ready":true}"#.into()));
    }
    Ok(OpenedInspection {
        overview,
        saved_views,
        fast_preview,
    })
}

fn selected(channel: &str) -> Result<Option<usize>, String> {
    match channel {
        "mix" => Ok(None),
        "left" => Ok(Some(0)),
        "right" => Ok(Some(1)),
        _ => Err("Unknown channel".into()),
    }
}

/// Full-track loudness samples, available on demand in the interactive inspector.
#[tauri::command]
pub async fn inspection_loudness(
    state: State<'_, Inspection>,
    id: u64,
) -> Result<Vec<LoudnessPoint>, String> {
    let session = state.session(id)?;
    spawn_blocking(move || {
        session
            .source()?
            .loudness(&|| session.stale())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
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

/// Binary little-endian powers in column order. No PCM crosses IPC.
#[tauri::command]
pub async fn inspection_spectrum(
    state: State<'_, Inspection>,
    id: u64,
    request: Transform,
) -> Result<Response, String> {
    let session = state.session(id)?;
    let fft = request.fft;
    if !(256..=16384).contains(&fft) || !fft.is_power_of_two() {
        return Err("Invalid FFT size".into());
    }
    let window = match request.window.as_str() {
        "Hann" => Window::Hann,
        "Hamming" => Window::Hamming,
        "Blackman-Harris" => Window::BlackmanHarris,
        _ => return Err("Unknown window".into()),
    };
    let channels = selected(&request.channel)?.map_or(Channels::MeanPower, Channels::Single);
    spawn_blocking(move || {
        // Keep a full FFT bin per row for subsequent frequency zooms.
        let width = 800;
        let height = fft / 2 + 1;
        let options = AnalysisOptions {
            width: width as u32,
            height: height as u32,
            window,
            channels,
            fft_size: Some(fft),
            hop_size: Some(fft / 2),
            aggregation: Aggregation::MeanPower,
            ..Default::default()
        };
        let result = session
            .source()?
            .spectrum(request.start, request.end, options, &|| session.stale())
            .map_err(|e| e.to_string())?;
        let mut bytes = Vec::with_capacity(width * height * 4);
        for col in 0..width {
            for power in result.power_rows().iter().skip(col).step_by(width) {
                bytes.extend_from_slice(&power.to_le_bytes());
            }
        }
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Peak-preserving lanes for the visible interval.
#[tauri::command]
pub async fn inspection_waveform(
    state: State<'_, Inspection>,
    id: u64,
    start: f64,
    end: f64,
    channel: String,
    split: bool,
) -> Result<Vec<Envelope>, String> {
    let session = state.session(id)?;
    let selected = selected(&channel)?;
    spawn_blocking(move || {
        session
            .source()?
            .waveform(start, end, selected, split, &|| session.stale())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
