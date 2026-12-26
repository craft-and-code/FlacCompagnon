//! Rank each displaced Mid grid once. Materialize only the selected spans,
//! so neither a shift nor the attenuated pass copies another whole track.
use super::{mid_side, LONG_LEN};
use crate::transcode::frames::FrameOrder;

pub(super) struct Source<'a> {
    left: &'a [f64],
    right: Option<&'a [f64]>,
    stereo: Option<(Vec<f64>, Vec<f64>)>,
}

impl<'a> Source<'a> {
    pub(super) fn new(ch: &'a [Vec<f64>]) -> Option<Self> {
        let left = ch.first()?.as_slice();
        let right = ch.get(1).map(Vec::as_slice);
        let stereo = right.map(|r| mid_side(left, r, 1.));
        Some(Self {
            left,
            right,
            stereo,
        })
    }
    pub(super) fn signals(&self) -> [&[f64]; 4] {
        match (&self.stereo, self.right) {
            (Some((mid, side)), Some(r)) => [self.left, r, mid, side],
            _ => [self.left; 4],
        }
    }
}

pub(super) struct Passage {
    pub(super) signals: Vec<Vec<f64>>,
}

#[derive(Clone, Copy)]
struct Shift(isize);

impl Shift {
    fn window(self, s: &[f64], frame: usize, span: usize) -> Option<(&[f64], usize)> {
        let at = frame.checked_mul(LONG_LEN)?;
        let pad = (self.0.max(0) as usize).saturating_sub(at);
        let start = at.checked_add(pad)?.checked_add_signed(-self.0)?;
        Some((
            s.get(start..start.checked_add(span.checked_sub(pad)?)?)?,
            pad,
        ))
    }
    fn energy(self, s: &[f64], f: usize, gain: f64) -> Option<f64> {
        let (window, _) = self.window(s, f, 2 * LONG_LEN)?;
        let sum = window.iter().map(|x| x * x).sum::<f64>();
        Some(10.0 * (sum * gain * gain).log10())
    }
}

pub(super) struct Selection<'a> {
    signals: [&'a [f64]; 4],
    order: FrameOrder,
    shift: Shift,
    gain: f64,
    frames: usize,
}

impl<'a> Selection<'a> {
    pub(super) fn new(src: &'a Source<'_>, frames: usize, delta: isize, gain: f64) -> Option<Self> {
        let signals = src.signals();
        let shift = Shift(delta);
        let mid = signals[2];
        let count = (mid.len().checked_add_signed(delta)? / LONG_LEN).saturating_sub(2);
        if count < frames || frames == 0 {
            return None;
        }
        let energies = (0..count)
            .map(|i| shift.energy(mid, i, gain))
            .collect::<Option<Vec<_>>>()?;
        Some(Self {
            signals,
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
        let avg = |s: &[f64]| {
            let sum = frames
                .iter()
                .map(|&f| self.shift.energy(s, f, self.gain))
                .sum::<Option<f64>>()?;
            Some(sum / self.frames as f64)
        };
        let mut signals = Vec::with_capacity(2);
        for [a, b] in self.signals.as_chunks::<2>().0 {
            let same = std::ptr::eq(*a, *b);
            let chosen = if same || avg(a)? >= avg(b)? { *a } else { *b };
            // Each frame needs room for the long window at the final offset.
            let mut pcm = Vec::with_capacity(self.frames.checked_mul(3 * LONG_LEN)?);
            for &f in &frames {
                let (w, pad) = self.shift.window(chosen, f, 3 * LONG_LEN)?;
                pcm.resize(pcm.len() + pad, 0.);
                pcm.extend(w.iter().map(|x| x * self.gain));
            }
            signals.push(pcm);
            if same {
                break;
            }
        }
        Some(Passage { signals })
    }
}

#[cfg(test)]
#[path = "../../../tests/unit/transcode/aac_passages.rs"]
mod tests;
