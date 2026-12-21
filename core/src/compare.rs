//! A/B bit-identity test: are two files the same decoded audio, after
//! lining up their starts? Tags, container and compression never matter.
//! Different masterings always differ, so a non-zero result says the audio
//! is not the same, not which file is better or damaged.
use crate::decode::{decode_to_pcm, PcmAudio};
use serde::Serialize;
use std::path::Path;

/// How far apart the two starts may be, in seconds (pregaps, encoder delay).
const MAX_SHIFT_SECS: f64 = 2.0;
/// A sample counts as the start of the audio once it reaches this level.
const ONSET: f32 = 1.0 / 1024.0;

/// What the comparison found.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Comparison {
    /// Every compared sample equal, and the same length after alignment.
    pub identical: bool,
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

fn onset(pcm: &PcmAudio, limit: usize) -> Option<usize> {
    pcm.samples
        .iter()
        .take(limit * pcm.channels)
        .position(|s| s.abs() >= ONSET)
        .map(|i| i / pcm.channels)
}

/// Compare decoded audio. Pure, so it is tested without files.
pub fn compare_pcm(a: &PcmAudio, b: &PcmAudio) -> Comparison {
    let mut result = Comparison {
        identical: false,
        offset_frames: 0,
        compared: 0,
        differing: 0,
        max_difference_dbfs: None,
        length_difference_frames: 0,
        incomparable: None,
    };
    if a.channels != b.channels || a.sample_rate != b.sample_rate || a.channels == 0 {
        result.incomparable = Some(format!(
            "A is {} Hz with {} channels, B is {} Hz with {} channels: only the same format can be compared sample by sample.",
            a.sample_rate, a.channels, b.sample_rate, b.channels
        ));
        return result;
    }
    let ch = a.channels;
    let limit = (MAX_SHIFT_SECS * f64::from(a.sample_rate)) as usize * 2;
    let offset = match (onset(a, limit), onset(b, limit)) {
        (Some(x), Some(y)) => y as i64 - x as i64,
        _ => 0,
    };
    let max_shift = (MAX_SHIFT_SECS * f64::from(a.sample_rate)) as i64;
    let offset = if offset.abs() > max_shift { 0 } else { offset };
    result.offset_frames = offset;
    let (skip_a, skip_b) = if offset >= 0 {
        (0, offset as usize)
    } else {
        ((-offset) as usize, 0)
    };
    let frames_a = a.samples.len() / ch - skip_a.min(a.samples.len() / ch);
    let frames_b = b.samples.len() / ch - skip_b.min(b.samples.len() / ch);
    let frames = frames_a.min(frames_b);
    result.length_difference_frames = frames_b as i64 - frames_a as i64;
    let xa = &a.samples[skip_a * ch..(skip_a + frames) * ch];
    let xb = &b.samples[skip_b * ch..(skip_b + frames) * ch];
    let mut largest = 0.0_f32;
    for (p, q) in xa.iter().zip(xb) {
        let d = (p - q).abs();
        if d > 0.0 {
            result.differing += 1;
            largest = largest.max(d);
        }
    }
    result.compared = xa.len() as u64;
    if result.differing > 0 {
        result.max_difference_dbfs = Some(20.0 * f64::from(largest).log10());
    }
    result.identical =
        result.differing == 0 && result.length_difference_frames == 0 && result.compared > 0;
    result
}

/// Decode both files and compare them.
pub fn compare_files(a: &Path, b: &Path) -> Result<Comparison, String> {
    let a = decode_to_pcm(a).map_err(|e| format!("A: {e}"))?;
    let b = decode_to_pcm(b).map_err(|e| format!("B: {e}"))?;
    Ok(compare_pcm(&a, &b))
}

#[cfg(test)]
#[path = "../tests/unit/compare.rs"]
mod tests;
