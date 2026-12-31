//! Borrow the decoder's PCM as-is. Only selected transform windows need
//! owned f64 samples. Ranking and clipping checks read the same view.
use std::{num::NonZeroUsize, ops::Range};

#[derive(Clone, Copy)]
pub(crate) enum Source<'a> {
    Planar(&'a [f64], Option<&'a [f64]>),
    Interleaved(&'a [f32], NonZeroUsize),
}

#[derive(Clone, Copy)]
pub(super) enum Signal {
    Left,
    Right,
    Mid(f64),
    Side(f64),
}

impl Signal {
    pub(super) fn sample(self, l: f64, r: f64) -> f64 {
        match self {
            Self::Left => l,
            Self::Right => r,
            Self::Mid(scale) => (l + r) * scale,
            Self::Side(scale) => (l - r) * scale,
        }
    }
}

impl<'a> Source<'a> {
    pub(super) fn new(channels: &'a [Vec<f64>]) -> Option<Self> {
        let first = channels.first()?;
        (!first.is_empty()).then(|| Self::Planar(first, channels.get(1).map(Vec::as_slice)))
    }

    pub(crate) fn interleaved(samples: &'a [f32], stride: usize) -> Option<Self> {
        (samples.len() >= stride).then_some(Self::Interleaved(samples, NonZeroUsize::new(stride)?))
    }

    pub(super) fn len(self) -> usize {
        match self {
            Self::Planar(l, r) => r.map_or(l.len(), |r| l.len().min(r.len())),
            Self::Interleaved(pcm, stride) => pcm.len() / stride,
        }
    }

    pub(super) fn stereo(self) -> bool {
        match self {
            Self::Planar(_, right) => right.is_some(),
            Self::Interleaved(_, stride) => stride.get() > 1,
        }
    }

    pub(super) fn mid(self, scale: f64) -> Signal {
        if self.stereo() {
            Signal::Mid(scale)
        } else {
            Signal::Left
        }
    }

    pub(super) fn window(
        self,
        signal: Signal,
        range: Range<usize>,
    ) -> Option<impl Iterator<Item = f64> + 'a> {
        // Clip the view once, outside the per-sample loop. Widen before
        // mixing so even a quiet Side retains the original f64 precision.
        let (left, right, samples, stride) = match self {
            Self::Planar(l, r) => (
                l.get(range.clone())?,
                r.unwrap_or(l).get(range)?,
                &[][..],
                1,
            ),
            Self::Interleaved(pcm, stride) => {
                let stride = stride.get();
                let start = range.start.checked_mul(stride)?;
                let end = range.end.checked_mul(stride)?;
                (&[][..], &[][..], pcm.get(start..end)?, stride)
            }
        };
        let planar = left
            .iter()
            .zip(right)
            .map(move |(&l, &r)| signal.sample(l, r));
        let interleaved = samples.chunks_exact(stride).map_while(move |frame| {
            let (l, rest) = frame.split_first()?;
            let r = rest.first().unwrap_or(l);
            Some(signal.sample(f64::from(*l), f64::from(*r)))
        });
        Some(planar.chain(interleaved))
    }

    pub(super) fn energy(self, signal: Signal, range: Range<usize>, gain: f64) -> Option<f64> {
        let sum = self.window(signal, range)?.map(|x| x * x).sum::<f64>();
        Some(10.0 * (sum * gain * gain).log10())
    }
}

#[cfg(test)]
#[path = "../../tests/unit/transcode/source.rs"]
mod tests;
