//! Preserve the FLAC verifier's signed little-endian PCM for browser searches.
//! Widen only the requested window. Every integer up to 24 bits and its
//! power-of-two normalization are exact in both f32 and f64.
use std::ops::Range;

// Pages contain whole frames, even for packed 24-bit stereo. A misleading
// STREAMINFO count can reserve at most one page (1.5 MiB) on the first block.
// Growing a single Vec could transiently double the browser's PCM budget.
const PAGE_FRAMES: usize = 1 << 18;

pub(crate) struct PackedPcm {
    pages: Vec<Vec<u8>>,
    frame_bytes: usize,
    channels: usize,
    scale: f64,
    expected: usize,
    frames: usize,
}

impl PackedPcm {
    // Same budget as the original 2^24 stereo frames stored as f32.
    const MAX_BYTES: usize = 128 * 1024 * 1024;

    pub(crate) fn new(frames: u64, channels: usize, bits: u32) -> Option<Self> {
        if !(1..=2).contains(&channels) || !(1..=24).contains(&bits) {
            return None;
        }
        let frame_bytes = channels * bits.div_ceil(8) as usize;
        let expected = usize::try_from(frames).ok()?;
        if !(1..=Self::MAX_BYTES / frame_bytes).contains(&expected) {
            return None;
        }
        Some(Self {
            pages: Vec::with_capacity(expected.div_ceil(PAGE_FRAMES)),
            frame_bytes,
            channels,
            scale: 1.0 / f64::from(1u32 << (bits - 1)),
            expected,
            frames: 0,
        })
    }

    pub(crate) fn append(&mut self, mut packet: &[u8]) -> Result<(), &'static str> {
        if !packet.len().is_multiple_of(self.frame_bytes)
            || packet.len() / self.frame_bytes > self.expected - self.frames
        {
            return Err("invalid FLAC frame count for the AAC/MP3 search");
        }
        while !packet.is_empty() {
            let offset = self.frames % PAGE_FRAMES;
            let available = (PAGE_FRAMES - offset).min(self.expected - self.frames);
            if offset == 0 {
                let mut page = Vec::new();
                page.try_reserve_exact(available * self.frame_bytes)
                    .map_err(|_| "not enough browser memory for the full AAC/MP3 search")?;
                self.pages.push(page);
            }
            let n = packet.len().min(available * self.frame_bytes);
            let (block, rest) = packet.split_at(n);
            self.pages
                .last_mut()
                .ok_or("missing PCM page")?
                .extend_from_slice(block);
            self.frames += n / self.frame_bytes;
            packet = rest;
        }
        Ok(())
    }

    pub(super) fn len(&self) -> usize {
        self.frames
    }

    pub(super) fn stereo(&self) -> bool {
        self.channels == 2
    }

    pub(super) fn pairs(
        &self,
        range: Range<usize>,
    ) -> Option<impl Iterator<Item = (f64, f64)> + '_> {
        if range.start > range.end || range.end > self.frames {
            return None;
        }
        let first = range.start / PAGE_FRAMES;
        let pages = self.pages.get(first..range.end.div_ceil(PAGE_FRAMES))?;
        let width = self.frame_bytes / self.channels;
        let sample = |bytes: &[u8]| {
            let value = match *bytes {
                [lo] => i32::from(lo as i8),
                [lo, hi] => i32::from(i16::from_le_bytes([lo, hi])),
                [lo, mid, hi] => i32::from_le_bytes([0, lo, mid, hi]) >> 8,
                _ => return None,
            };
            Some(f64::from(value) * self.scale)
        };
        let frames = pages.iter().enumerate().flat_map(move |(index, page)| {
            let base = (first + index) * PAGE_FRAMES;
            let start = range.start.saturating_sub(base);
            let end = (range.end - base).min(PAGE_FRAMES);
            page.chunks_exact(self.frame_bytes)
                .skip(start)
                .take(end - start)
        });
        Some(frames.map_while(move |frame| {
            let (left, right) = frame.split_at_checked(width)?;
            let l = sample(left)?;
            Some((l, if right.is_empty() { l } else { sample(right)? }))
        }))
    }
}

#[cfg(test)]
#[path = "../../tests/unit/transcode/packed.rs"]
mod tests;
