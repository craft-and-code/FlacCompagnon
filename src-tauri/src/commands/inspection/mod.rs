//! One cancellable track at a time. A stale decode can never replace a newer track.
pub mod images;
mod sessions;

pub use sessions::Inspection;

use flaccompagnon_core::{
    inspection::{
        check_report_crc32, Envelope, LoudnessPoint, OpenStage, Overview, PreviewEvent,
        PreviewSink, Source,
    },
    is_supported_audio, spectrogram,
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

/// Check that a decoded preview still represents the file on disk.
#[tauri::command]
pub async fn verify_inspection_source(state: State<'_, Inspection>, id: u64) -> Result<(), String> {
    let session = state.session(id)?;
    spawn_blocking(move || session.verify_source())
        .await
        .map_err(|error| error.to_string())?
}

pub(super) mod stream;
use stream::Transform;

/// The least time between two decoding progress messages.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);

/// Audio overview and existing PNGs in display order. A missing list means discovery failed.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedInspection {
    #[serde(flatten)]
    overview: Overview,
    saved_views: Option<Vec<String>>,
    streamed: bool,
}

/// The table can reuse saved views, while an explicit request needs live data.
#[derive(serde::Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum PreviewPolicy {
    Auto,
    Live,
    Cached,
}

/// Select the requested transform and check an existing report when available.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenOptions {
    fast: bool,
    policy: PreviewPolicy,
    expected_crc32: Option<String>,
}

/// Verify the source before drawing. Only the ready event commits the latest attempt.
#[tauri::command]
pub async fn open_inspection(
    state: State<'_, Inspection>,
    id: u64,
    path: PathBuf,
    prefix: String,
    options: OpenOptions,
    preview: Channel,
) -> Result<OpenedInspection, String> {
    if !is_supported_audio(&path) || !path.is_absolute() {
        return Err("Expected an audio file".into());
    }
    let (session, cached) = state.begin(id, path)?;
    let completion = preview.clone();
    let (opened, saved_views, streamed) = spawn_blocking(move || {
        let OpenOptions {
            fast,
            policy,
            expected_crc32,
        } = options;
        let expected_crc32 = expected_crc32.as_deref();
        let (saved_views, may_stream) =
            images::opening_views(&session.path, &prefix, policy == PreviewPolicy::Auto);
        let streamed = policy != PreviewPolicy::Cached && may_stream;
        let reused = if streamed {
            None
        } else {
            session.reuse(cached)
        };
        if let Some(opened) = reused {
            check_report_crc32(opened.1.file_crc32(), expected_crc32)?;
            return Ok((opened, saved_views, false));
        }
        let decoder = spectrogram::requires_dsd_decoder(&session.path)
            .then(crate::ffmpeg::resolve_ffmpeg)
            .flatten();
        let options = stream::opening_options(fast);
        let sink = |event: PreviewEvent<'_>| {
            if !session.stale() {
                stream::send(&preview, (options.width, options.height), event);
            }
        };
        // Hashing and decoding report hundreds of steps; ten a second keep
        // the status line moving without flooding the webview. Each stage's
        // first report (done = 0) always goes through.
        let last_step = Mutex::new(None::<Instant>);
        let progress = |stage: OpenStage| {
            let (name, done, total) = match stage {
                OpenStage::Counting | OpenStage::Measuring => {
                    let name = if stage == OpenStage::Counting {
                        "counting"
                    } else {
                        "measuring"
                    };
                    let json = serde_json::json!({ "stage": name });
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
        let preview = streamed.then_some((&options, &sink as PreviewSink<'_>));
        Source::open_with_checked_preview(
            &session.path,
            decoder,
            expected_crc32,
            preview,
            &progress,
            &|| session.stale(),
        )
        // An opening retry may finish decoding without a usable spectrum.
        // Never accept the columns from the previous attempt in that case.
        .map(|(source, overview, plot)| ((Arc::new(source), overview), saved_views, plot.is_some()))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    let overview = state.publish(id, opened)?;
    if streamed {
        stream::ready(&completion);
    }
    Ok(OpenedInspection {
        overview,
        saved_views,
        streamed,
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

/// Recompute a zoom or channel, streaming powers when the client supplies a channel.
#[tauri::command]
pub async fn inspection_spectrum(
    state: State<'_, Inspection>,
    id: u64,
    request: Transform,
    preview: Channel,
    fast: bool,
    retry: bool,
) -> Result<Response, String> {
    let session = state.session(id)?;
    spawn_blocking(move || stream::transform(session, request, (!retry).then_some(preview), fast))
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
