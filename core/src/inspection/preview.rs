//! A spectrogram computed during the inspector's opening decode pass.
//!
//! Opening a track already decodes every sample once (for the peaks, clips
//! and overview). Feeding the same samples to a spectrogram on a second
//! thread gives the preview with no further decode, and the transforms run
//! while the decoder keeps going. For a track too long to keep in memory this
//! saves a whole second decode. Idea studied in Spek (GPL-3.0): decode and
//! transform concurrently in one pass; reimplemented here, no Spek code used.

use crate::spectrogram::{AnalysisOptions, SignalInfo, Spectrogram, SpectrogramBuilder};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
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

pub(super) struct Worker<'scope> {
    sender: SyncSender<Message>,
    handle: ScopedJoinHandle<'scope, Option<Spectrogram>>,
}

impl<'scope> Worker<'scope> {
    pub(super) fn spawn<'env>(
        scope: &'scope Scope<'scope, 'env>,
        options: AnalysisOptions,
        sink: PreviewSink<'env>,
    ) -> Self {
        let (sender, receiver) = sync_channel(QUEUE);
        let handle = scope.spawn(move || build(&receiver, options, sink));
        Self { sender, handle }
    }

    /// The decoded track's real dimensions, once the decoder knows them.
    pub(super) fn start(&self, info: SignalInfo) {
        let _ = self.sender.send(Message::Start(info));
    }

    pub(super) fn push(&self, samples: &[f32]) {
        let _ = self.sender.send(Message::Samples(samples.to_vec()));
    }

    /// The finished spectrogram, or `None` if it could not be completed.
    pub(super) fn finish(self) -> Option<Spectrogram> {
        drop(self.sender);
        self.handle.join().ok().flatten()
    }
}

fn build(
    receiver: &Receiver<Message>,
    options: AnalysisOptions,
    sink: PreviewSink<'_>,
) -> Option<Spectrogram> {
    let Ok(Message::Start(info)) = receiver.recv() else {
        return None;
    };
    sink(PreviewEvent::Started(info));
    let mut builder = SpectrogramBuilder::new(info, options).ok();
    let (mut sent, mut last) = (0, Instant::now());
    for message in receiver {
        let (Some(target), Message::Samples(samples)) = (builder.as_mut(), message) else {
            continue;
        };
        if target.push_interleaved(&samples).is_err() {
            builder = None;
        } else if last.elapsed() >= EVERY && target.settled_columns() > sent {
            let settled = target.settled_columns();
            let powers = target.columns(sent, settled);
            sink(PreviewEvent::Columns {
                first: sent,
                powers: &powers,
            });
            (sent, last) = (settled, Instant::now());
        }
    }
    // Ends with the sender: `finish` rejects a stream that stopped early.
    let done = builder?.finish().ok()?;
    let (width, height) = done.dimensions();
    let rows = done.power_rows();
    let powers: Vec<f32> = (sent..width)
        .flat_map(|column| (0..height).map(move |row| (row, column)))
        .map(|(row, column)| rows[(row * width + column) as usize])
        .collect();
    sink(PreviewEvent::Columns {
        first: sent,
        powers: &powers,
    });
    Some(done)
}

#[cfg(test)]
#[path = "../../tests/unit/inspection/preview.rs"]
mod tests;
