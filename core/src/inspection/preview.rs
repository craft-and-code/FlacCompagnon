//! A spectrogram computed during the inspector's opening decode pass.
//!
//! Opening a track already decodes every sample once (for the peaks, clips
//! and overview). Feeding the same samples to a spectrogram on a second
//! thread gives the preview with no further decode, and the transforms run
//! while the decoder keeps going. For a track too long to keep in memory this
//! saves a whole second decode. Idea studied in Spek (GPL-3.0): decode and
//! transform concurrently in one pass; reimplemented here, no Spek code used.

use crate::spectrogram::{AnalysisOptions, SignalInfo, Spectrogram, SpectrogramBuilder};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc::{sync_channel, Receiver, RecvTimeoutError, SyncSender},
    Arc,
};
use std::thread::{Scope, ScopedJoinHandle};
use std::time::{Duration, Instant};

/// What a growing preview reports, in order: `Started` once the decoder knows
/// the track's dimensions (again if opening is retried), then finished
/// columns left to right, each listing its rows from the lowest frequency.
pub enum PreviewEvent<'a> {
    /// The decoded track's real rate, channels and frame count.
    Started(SignalInfo),
    /// Finished columns starting at column `first`.
    Columns {
        /// Index of the first column in `powers`.
        first: u32,
        /// Linear powers, column after column, `height` rows each.
        powers: &'a [f32],
    },
}

/// Receives preview events on the transform thread.
pub type PreviewSink<'a> = &'a (dyn Fn(PreviewEvent<'_>) + Sync);

/// The least time between two `Columns` events, so the window redraws
/// smoothly without being flooded.
const EVERY: Duration = Duration::from_millis(80);

enum Message {
    Start(SignalInfo),
    Samples(Vec<f32>),
}

/// Packets in flight between the decoder and the transform thread. Small:
/// a slower transform makes the decoder wait rather than buffer the track.
const QUEUE: usize = 16;
const FINISH_POLL: Duration = Duration::from_millis(20);

pub(super) struct Worker<'scope> {
    sender: SyncSender<Message>,
    handle: ScopedJoinHandle<'scope, Option<Spectrogram>>,
    aborted: Arc<AtomicBool>,
    completion: Receiver<()>,
}

impl<'scope> Worker<'scope> {
    pub(super) fn spawn<'env>(
        scope: &'scope Scope<'scope, 'env>,
        options: AnalysisOptions,
        sink: PreviewSink<'env>,
    ) -> Self {
        let (sender, receiver) = sync_channel(QUEUE);
        let (finished, completion) = sync_channel(1);
        let aborted = Arc::new(AtomicBool::new(false));
        let stop = aborted.clone();
        let handle = scope.spawn(move || {
            let result = build(&receiver, options, sink, &|| stop.load(Ordering::Relaxed));
            let _ = finished.send(());
            result
        });
        Self {
            sender,
            handle,
            aborted,
            completion,
        }
    }

    /// The decoded track's real dimensions, once the decoder knows them.
    pub(super) fn start(&self, info: SignalInfo) {
        let _ = self.sender.send(Message::Start(info));
    }

    pub(super) fn push(&self, samples: &[f32]) {
        let _ = self.sender.send(Message::Samples(samples.to_vec()));
    }

    /// Cancel an abandoned decode before draining queued FFT work.
    pub(super) fn abort(self) {
        self.aborted.store(true, Ordering::Relaxed);
    }

    /// The finished spectrogram, or `None` if it could not be completed.
    pub(super) fn finish(self, cancelled: &dyn Fn() -> bool) -> Option<Spectrogram> {
        drop(self.sender);
        // The cancellation callback belongs to the decoder thread. Keep checking
        // it while the transform drains the last packets and boundary windows.
        loop {
            if cancelled() {
                self.aborted.store(true, Ordering::Relaxed);
                break;
            }
            if !matches!(
                self.completion.recv_timeout(FINISH_POLL),
                Err(RecvTimeoutError::Timeout)
            ) {
                break;
            }
        }
        self.handle.join().ok().flatten()
    }
}

fn build(
    receiver: &Receiver<Message>,
    options: AnalysisOptions,
    sink: PreviewSink<'_>,
    cancelled: &dyn Fn() -> bool,
) -> Option<Spectrogram> {
    let Ok(Message::Start(info)) = receiver.recv() else {
        return None;
    };
    if cancelled() {
        return None;
    }
    let mut builder = Progressive::new(info, options, Some(sink)).ok()?;
    for message in receiver {
        if cancelled() {
            return None;
        }
        if let Message::Samples(samples) = message {
            builder.push(&samples, cancelled).ok()?;
        }
    }
    if cancelled() {
        return None;
    }
    builder.finish(cancelled).ok()
}

/// Publish only immutable columns, including the boundary windows at the end.
pub(crate) struct Progressive<'a> {
    builder: SpectrogramBuilder,
    sink: Option<PreviewSink<'a>>,
    sent: u32,
    last: Instant,
}

impl<'a> Progressive<'a> {
    pub(crate) fn new(
        info: SignalInfo,
        options: AnalysisOptions,
        sink: Option<PreviewSink<'a>>,
    ) -> Result<Self, crate::spectrogram::Error> {
        let builder = SpectrogramBuilder::new(info, options)?;
        if let Some(send) = sink {
            send(PreviewEvent::Started(info));
        }
        Ok(Self {
            builder,
            sink,
            sent: 0,
            last: Instant::now(),
        })
    }

    pub(crate) fn push(
        &mut self,
        samples: &[f32],
        cancelled: &dyn Fn() -> bool,
    ) -> Result<(), crate::spectrogram::Error> {
        self.builder
            .push_interleaved_cancellable(samples, cancelled)?;
        if cancelled() {
            return Err(crate::spectrogram::Error::Cancelled);
        }
        if let Some(send) = self.sink {
            let settled = self.builder.settled_columns();
            if settled > self.sent && (self.sent == 0 || self.last.elapsed() >= EVERY) {
                let powers = self.builder.columns(self.sent, settled);
                if cancelled() {
                    return Err(crate::spectrogram::Error::Cancelled);
                }
                send(PreviewEvent::Columns {
                    first: self.sent,
                    powers: &powers,
                });
                self.sent = settled;
                self.last = Instant::now();
            }
        }
        Ok(())
    }

    pub(crate) fn finish(
        self,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Spectrogram, crate::spectrogram::Error> {
        let done = self.builder.finish_cancellable(cancelled)?;
        if cancelled() {
            return Err(crate::spectrogram::Error::Cancelled);
        }
        if let Some(send) = self.sink {
            let (width, height) = done.dimensions();
            let rows = done.power_rows();
            if self.sent < width {
                let mut powers = Vec::with_capacity((width - self.sent) as usize * height as usize);
                for column in self.sent..width {
                    powers.extend(rows.iter().skip(column as usize).step_by(width as usize));
                }
                if cancelled() {
                    return Err(crate::spectrogram::Error::Cancelled);
                }
                send(PreviewEvent::Columns {
                    first: self.sent,
                    powers: &powers,
                });
            }
        }
        Ok(done)
    }
}

#[cfg(test)]
#[path = "../../tests/unit/inspection/preview.rs"]
mod tests;
