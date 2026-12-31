//! Choosing *where* in the file to look, and *which* channel signal to look
//! at.
//!
//! Both codecs rank frames by energy following the paper's §1.4. MP3 also
//! checks for full-scale samples in the filterbank input because clipping
//! can hide the quantization grid even in a high-energy passage.
//!
//! # Why the loudest frames
//!
//! §1.3 puts it plainly — "detection can be improved by selecting only
//! high-energy frames". A quiet passage gives the encoder little to quantize:
//! most coefficients land near zero, the lattice is coarse relative to the
//! signal, and the rounding error carries almost no information either way.
//! Loud frames exercise the quantizer across its range, so that is where the
//! grid is visible.

/// Energy of every analysis frame, in dB.
///
/// Frames overlap by half: frame `f` spans `f·frame_len` to
/// `(f+2)·frame_len`, matching the codec's own 50%-overlapped transform. The
/// last two frames' worth of samples are dropped rather than zero-padded —
/// a padded frame's energy is not comparable to a full one's, and it would
/// compete for a place in the top list on false terms.
///
/// Returns an empty vector for a signal shorter than three frames, which is
/// the caller's signal that the file is too short to analyze.
pub fn frame_energies_db(signal: &[f64], frame_len: usize) -> Vec<f64> {
    if frame_len == 0 {
        return Vec::new();
    }
    let count = (signal.len() / frame_len).saturating_sub(2);
    (0..count)
        .map(|f| {
            let start = f * frame_len;
            let energy: f64 = signal
                .get(start..start + 2 * frame_len)
                .map(|w| w.iter().map(|s| s * s).sum())
                .unwrap_or(0.0);
            // dB purely so the values stay comparable when printed; the
            // ordering is the same either way since log is monotonic. Silence
            // gives -inf, which sorts last — correct, it is the least useful
            // frame there is.
            10.0 * energy.log10()
        })
        .collect()
}

/// Indices of the `wanted` highest-energy frames.
///
/// Ties are broken by frame index so the choice is reproducible: a file
/// containing a long stretch of identical frames (digital silence, a held
/// tone) would otherwise give a different answer per run depending on the
/// sort's internal ordering, and a detector whose verdict moves between runs
/// on the same file is worse than a slightly less optimal one.
///
/// Fewer than `wanted` frames are returned when the file is short; the caller
/// decides whether that is still enough to judge.
pub fn top_frames(energies_db: &[f64], wanted: usize) -> Vec<usize> {
    let mut order: Vec<usize> = (0..energies_db.len()).collect();
    order.sort_by(|&a, &b| energies_db[b].total_cmp(&energies_db[a]).then(a.cmp(&b)));
    order.truncate(wanted);
    order
}

/// Select exactly the calibrated number of frames, with enough trailing
/// samples for the transform at every alignment. `context_frames` is 2 for
/// AAC and 3 for MP3 (which also needs the preceding PQMF granule).
///
/// Returning a shorter selection would silently apply a threshold calibrated
/// for a different number of observations. Select once on M in stereo and
/// pass the same indices to every channel sweep, as in the MATLAB reference.
pub fn select_frames(
    signal: &[f64],
    frame_len: usize,
    context_frames: usize,
    wanted: usize,
) -> Option<Vec<usize>> {
    let energies = candidate_energies(signal, frame_len, context_frames, wanted)?;
    Some(top_frames(&energies, wanted))
}

fn candidate_energies(
    signal: &[f64],
    frame_len: usize,
    context_frames: usize,
    wanted: usize,
) -> Option<Vec<f64>> {
    if frame_len == 0 || wanted == 0 {
        return None;
    }
    let mut energies = frame_energies_db(signal, frame_len);
    energies.truncate((signal.len() / frame_len).saturating_sub(context_frames));
    if energies.len() < wanted {
        return None;
    }
    Some(energies)
}

/// Rank once. Exclude the full transform span of prior groups, including
/// the last alignment, without treating excluded frames as silence.
pub(super) struct FrameOrder {
    order: Vec<usize>,
    used: Vec<bool>,
    context: usize,
}

impl FrameOrder {
    pub(super) fn new(energies: &[f64], context: usize) -> Self {
        Self {
            order: top_frames(energies, energies.len()),
            used: vec![false; energies.len()],
            context,
        }
    }

    pub(super) fn next(
        &mut self,
        wanted: usize,
        prefer: impl Fn(usize) -> bool,
    ) -> Option<Vec<usize>> {
        let available = self.order.iter().copied().filter(|&i| !self.used[i]);
        let mut group: Vec<_> = available
            .clone()
            .filter(|&i| prefer(i))
            .take(wanted)
            .collect();
        if group.len() < wanted {
            // Preserve the original energy ranking if the clipping guard
            // cannot supply a whole calibrated group.
            group = available.take(wanted).collect();
        }
        if wanted == 0 || group.len() != wanted {
            return None;
        }
        for &i in &group {
            let end = (i + self.context + 1).min(self.used.len());
            self.used[i.saturating_sub(self.context)..end].fill(true);
        }
        Some(group)
    }
}

/// Prefer energetic MP3 windows without full-scale samples in either input.
pub(super) fn mp3_groups<'a>(
    source: super::Source<'a>,
    params: &super::Mp3Params,
    bits: Option<u32>,
) -> Option<impl FnMut() -> Option<Vec<usize>> + 'a> {
    use super::source::Signal;
    use super::{mp3_tables::GRANULE_LEN, pqmf::CARRY_START};
    let wanted = params.frames;
    let count = (source.len() / GRANULE_LEN).saturating_sub(3);
    if wanted == 0 || count < wanted {
        return None;
    }
    let mid = source.mid(0.5);
    let energies = (0..count)
        .map(|f| source.energy(mid, f * GRANULE_LEN..(f + 2) * GRANULE_LEN, 1.))
        .collect::<Option<Vec<_>>>()?;
    let mut ranked = FrameOrder::new(&energies, 3);
    // Signed PCM is divided by 2^(bits - 1). The positive endpoint is
    // one step below unity, or rounds to unity in the f32 decode.
    let positive = match bits {
        Some(depth @ 2..=32) => 1.0 - 2.0_f64.powi(1 - depth as i32),
        _ => 1.0,
    };
    // Union of all aligned filterbank inputs, including the carried tail
    // of the previous granule. The end of the last window is exclusive.
    let end = 3 * GRANULE_LEN + params.alignment_count() - 1;
    Some(move || {
        ranked.next(wanted, |i| {
            if !energies[i].is_finite() {
                return false;
            }
            let start = i * GRANULE_LEN;
            let clear = |signal| {
                source
                    .window(signal, start + CARRY_START..start + end)
                    .is_some_and(|mut samples| {
                        samples.all(|x| x != -1.0 && x != positive && x != 1.0)
                    })
            };
            clear(Signal::Left) && (!source.stereo() || clear(Signal::Right))
        })
    })
}

/// Mean energy, in dB, over the given frames.
///
/// The mean of the decibel values rather than the decibels of the mean
/// energy: those differ, and this one is what the reference uses to decide
/// which of two channels to test. Returns `-inf` for an empty selection, so
/// a channel with nothing to measure always loses the comparison.
pub fn mean_energy_db(energies_db: &[f64], frames: &[usize]) -> f64 {
    if frames.is_empty() {
        return f64::NEG_INFINITY;
    }
    let sum: f64 = frames.iter().filter_map(|&f| energies_db.get(f)).sum();
    sum / frames.len() as f64
}

/// Mid and side signals, `(l + r)·k` and `(l − r)·k`.
///
/// `k` is 1 for AAC and ½ for MP3 — the reference implementations use different matrices, and it is not a detail that can be normalised away here: the
/// scale feeds straight into `φ^dz` (eq. 2), which is a logarithm of the
/// coefficient peak, so a factor of two shifts every scalefactor the search
/// tries by exactly 4 steps.
///
/// Channels of unequal length are truncated to the shorter, rather than
/// refused: a decoder that returns a partial last frame on one channel should
/// not sink the whole analysis.
pub fn mid_side(left: &[f64], right: &[f64], k: f64) -> (Vec<f64>, Vec<f64>) {
    let n = left.len().min(right.len());
    let mut mid = Vec::with_capacity(n);
    let mut side = Vec::with_capacity(n);
    for (&l, &r) in left.iter().zip(right) {
        mid.push(super::source::Signal::Mid(k).sample(l, r));
        side.push(super::source::Signal::Side(k).sample(l, r));
    }
    (mid, side)
}

#[cfg(test)]
#[path = "../../tests/unit/transcode/frames.rs"]
mod tests;
