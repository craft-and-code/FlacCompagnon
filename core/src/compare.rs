//! Compare decoded audio sample by sample, optionally skipping leading silence.
//! Only the opening is buffered across packets so long recordings stay comparable.
use aede_audio::decode::PcmStreamDecoder;
use serde::Serialize;
use std::path::Path;

/// How far apart the two starts may be, in seconds (pregaps, encoder delay).
const MAX_SHIFT_SECS: usize = 2;
/// A frame counts as the start at the first sample above this amplitude.
const ONSET: f64 = 1.0 / 1024.0;
/// Compare a short section of the onset to confirm a candidate alignment.
const ONSET_CHECK_MS: usize = 20;

/// What the comparison found.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Comparison {
    /// Every compared sample equal, and the same length after alignment.
    pub identical: bool,
    /// Sample rate of the compared audio.
    pub sample_rate: u32,
    /// Frames B starts later than A (negative: earlier).
    pub offset_frames: i64,
    /// Interleaved samples compared after alignment.
    pub compared: u64,
    /// How many of them differ.
    pub differing: u64,
    /// Largest difference in dBFS, `None` when nothing differs.
    pub max_difference_dbfs: Option<f64>,
    /// Frames left over at the end of the longer file after alignment.
    pub length_difference_frames: i64,
    /// Why the samples could not be compared at all.
    pub incomparable: Option<String>,
}

type Chunk = Result<Option<Vec<f64>>, String>;

struct Input<F> {
    rate: u32,
    channels: usize,
    channel_mask: Option<u32>,
    next: F,
    samples: Vec<f64>,
    cursor: usize,
    eof: bool,
}

impl<F: FnMut() -> Chunk> Input<F> {
    fn new(rate: u32, channels: usize, channel_mask: Option<u32>, next: F) -> Self {
        Self {
            rate,
            channels,
            channel_mask,
            next,
            samples: Vec::new(),
            cursor: 0,
            eof: false,
        }
    }

    fn fill(&mut self, count: usize) -> Result<(), String> {
        while self.samples.len() < count && !self.eof {
            match (self.next)()? {
                Some(packet) => self.samples.extend(packet),
                None => self.eof = true,
            }
        }
        Ok(())
    }

    fn remaining(&mut self) -> Result<&[f64], String> {
        if self.cursor == self.samples.len() {
            self.samples.clear();
            self.cursor = 0;
            self.fill(self.channels)?;
        }
        Ok(&self.samples[self.cursor..])
    }

    fn count_tail(&mut self) -> Result<i64, String> {
        let mut count = 0;
        loop {
            let len = self.remaining()?.len();
            if len == 0 {
                return Ok(count);
            }
            self.cursor += len;
            count += (len / self.channels) as i64;
        }
    }
}

fn alignment(a: &[f64], b: &[f64], ch: usize, limit: usize, window: usize) -> i64 {
    let onset = |samples: &[f64]| {
        samples
            .iter()
            .take(limit.saturating_mul(2).saturating_mul(ch))
            .position(|sample| sample.abs() >= ONSET)
            .map(|index| index / ch)
    };
    let Some((x, y)) = onset(a).zip(onset(b)) else {
        return 0;
    };
    let shift = y.abs_diff(x);
    if shift == 0 || shift > limit {
        return 0;
    }

    // Different songs can cross the onset threshold at different times.
    // Accept the shift only if it discards silence and the openings match.
    let later = if y > x { b } else { a };
    if later[..shift * ch].iter().any(|sample| *sample != 0.0) {
        return 0;
    }
    let from_a = &a[x * ch..];
    let from_b = &b[y * ch..];
    let check = window
        .saturating_mul(ch)
        .min(from_a.len())
        .min(from_b.len());
    if from_a[..check] == from_b[..check] {
        y as i64 - x as i64
    } else {
        0
    }
}

fn compare(
    mut a: Input<impl FnMut() -> Chunk>,
    mut b: Input<impl FnMut() -> Chunk>,
) -> Result<Comparison, String> {
    let mut result = Comparison {
        identical: false,
        sample_rate: a.rate,
        offset_frames: 0,
        compared: 0,
        differing: 0,
        max_difference_dbfs: None,
        length_difference_frames: 0,
        incomparable: None,
    };
    if a.channels != b.channels || a.rate != b.rate {
        result.incomparable = Some(format!(
            "Sample rate and channel count must match. A has {} Hz and {} channel(s). B has {} Hz and {} channel(s).",
            a.rate, a.channels, b.rate, b.channels
        ));
        return Ok(result);
    }

    let ch = a.channels;
    // Mono files can use different default speaker labels for their single
    // channel. With multiple channels, the speaker assignment matters.
    if ch > 1
        && a.channel_mask
            .zip(b.channel_mask)
            .is_some_and(|(x, y)| x != y)
    {
        result.incomparable = Some("Tracks A and B have different speaker layouts.".into());
        return Ok(result);
    }

    let rate = a.rate as usize;
    let limit = rate.saturating_mul(MAX_SHIFT_SECS);
    let window = rate.saturating_mul(ONSET_CHECK_MS).div_ceil(1000);
    let prefix = limit
        .saturating_mul(2)
        .saturating_add(window)
        .saturating_mul(ch);
    a.fill(prefix)?;
    b.fill(prefix)?;
    if ch == 0 || rate == 0 || a.samples.is_empty() || b.samples.is_empty() {
        result.incomparable = Some("Both tracks must contain decoded audio.".into());
        return Ok(result);
    }

    let offset = alignment(&a.samples, &b.samples, ch, limit, window);
    result.offset_frames = offset;
    let skip = offset.unsigned_abs() as usize * ch;
    if offset < 0 {
        a.cursor = skip;
    } else {
        b.cursor = skip;
    }
    let mut largest = 0.0_f64;
    loop {
        let x = a.remaining()?;
        let y = b.remaining()?;
        let count = x.len().min(y.len());
        if count == 0 {
            result.length_difference_frames = b.count_tail()? - a.count_tail()?;
            break;
        }
        for (&p, &q) in x.iter().zip(y) {
            let difference = (p - q).abs();
            if difference > 0.0 {
                result.differing += 1;
                largest = largest.max(difference);
            }
        }
        result.compared += count as u64;
        a.cursor += count;
        b.cursor += count;
    }
    if result.differing > 0 {
        result.max_difference_dbfs = Some(20.0 * largest.log10());
    }
    result.identical =
        result.differing == 0 && result.length_difference_frames == 0 && result.compared > 0;
    Ok(result)
}

fn open(path: &Path, slot: &'static str) -> Result<Input<impl FnMut() -> Chunk>, String> {
    let mut decoder = PcmStreamDecoder::open(path).map_err(|error| format!("{slot}: {error}"))?;
    Ok(Input::new(
        decoder.sample_rate,
        decoder.channels,
        decoder.channel_mask,
        move || {
            // Keep the low bits of 32-bit integer and double-precision sources.
            decoder
                .next_chunk_f64()
                .map_err(|error| format!("{slot}: {error}"))
        },
    ))
}

/// Decode both tracks progressively and compare the resulting PCM.
pub fn compare_files(a: &Path, b: &Path) -> Result<Comparison, String> {
    compare(open(a, "A")?, open(b, "B")?)
}

#[cfg(test)]
#[path = "../tests/unit/compare.rs"]
mod tests;
