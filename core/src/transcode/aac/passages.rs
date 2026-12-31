//! Rank each displaced Mid grid once. Materialize only the selected spans,
//! so neither a shift nor the attenuated pass copies another whole track.
use super::{Source, LONG_LEN};
use crate::transcode::{frames::FrameOrder, source::Signal};
use std::ops::Range;

pub(super) struct Passage {
    pub(super) signals: Vec<Vec<f64>>,
}

#[derive(Clone, Copy)]
struct Shift(isize);

impl Shift {
    fn window(self, frame: usize, span: usize) -> Option<(Range<usize>, usize)> {
        let at = frame.checked_mul(LONG_LEN)?;
        let pad = (self.0.max(0) as usize).saturating_sub(at);
        let start = at.checked_add(pad)?.checked_add_signed(-self.0)?;
        Some((start..start.checked_add(span.checked_sub(pad)?)?, pad))
    }
    fn energy(self, src: Source<'_>, signal: Signal, f: usize, gain: f64) -> Option<f64> {
        let (window, _) = self.window(f, 2 * LONG_LEN)?;
        src.energy(signal, window, gain)
    }
}

pub(super) struct Selection<'a> {
    src: Source<'a>,
    order: FrameOrder,
    shift: Shift,
    gain: f64,
    frames: usize,
}

impl<'a> Selection<'a> {
    pub(super) fn new(src: &Source<'a>, frames: usize, delta: isize, gain: f64) -> Option<Self> {
        let shift = Shift(delta);
        let mid = src.mid(1.);
        let count = (src.len().checked_add_signed(delta)? / LONG_LEN).saturating_sub(2);
        if count < frames || frames == 0 {
            return None;
        }
        let energies = (0..count)
            .map(|i| shift.energy(*src, mid, i, gain))
            .collect::<Option<Vec<_>>>()?;
        Some(Self {
            src: *src,
            order: FrameOrder::new(&energies, 2),
            shift,
            gain,
            frames,
        })
    }

    pub(super) fn skip(&mut self, groups: usize) -> Option<()> {
        for _ in 0..groups {
            self.order.next(self.frames, |_| true)?;
        }
        Some(())
    }

    pub(super) fn next(&mut self) -> Option<Passage> {
        let frames = self.order.next(self.frames, |_| true)?;
        let avg = |s| {
            let sum = frames
                .iter()
                .map(|&f| self.shift.energy(self.src, s, f, self.gain))
                .sum::<Option<f64>>()?;
            Some(sum / self.frames as f64)
        };
        let mut signals = Vec::with_capacity(2);
        for [a, b] in [
            [Signal::Left, Signal::Right],
            [Signal::Mid(1.), Signal::Side(1.)],
        ] {
            let chosen = if !self.src.stereo() || avg(a)? >= avg(b)? {
                a
            } else {
                b
            };
            // Each frame needs room for the long window at the final offset.
            let mut pcm = Vec::with_capacity(self.frames.checked_mul(3 * LONG_LEN)?);
            for &f in &frames {
                let (w, pad) = self.shift.window(f, 3 * LONG_LEN)?;
                pcm.resize(pcm.len() + pad, 0.);
                pcm.extend(self.src.window(chosen, w)?.map(|x| x * self.gain));
            }
            signals.push(pcm);
            if !self.src.stereo() {
                break;
            }
        }
        Some(Passage { signals })
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/aac_passages.rs"]
mod tests;
