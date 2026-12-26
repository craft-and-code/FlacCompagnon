//! Sweep only the requested offsets. Every worker owns its buffers and
//! returns exact counts so scheduling has no influence on tied positions.
use super::{
    passages::Passage,
    profile::{Cell, Peak, Profile},
    BandSet, Windows, Worker, LONG_LEN,
};

pub(super) struct Sweep<'a> {
    pub bands: &'a BandSet,
    pub cancelled: &'a (dyn Fn() -> bool + Sync),
}

impl Sweep<'_> {
    pub(super) fn measure(
        &self,
        pass: &Passage,
        grid: &mut Profile,
        offsets: &[usize],
    ) -> Option<()> {
        if offsets.is_empty() {
            return Some(());
        }
        let workers = std::thread::available_parallelism()
            .map_or(1, usize::from)
            .min(offsets.len());
        let mut results = vec![[Peak::default(); 2]; offsets.len()];
        let per = offsets.len().div_ceil(workers);
        let win = Windows::new();
        let run = |keys: &[usize], out: &mut [Cell]| {
            let mut worker = Worker::new();
            for (&pos, cell) in keys.iter().zip(out) {
                if (self.cancelled)() {
                    return None;
                }
                *cell = self.position(pass, pos, &mut worker, &win)?;
            }
            Some(())
        };
        if workers == 1 {
            run(offsets, &mut results)?;
        } else {
            std::thread::scope(|scope| {
                let jobs = offsets
                    .chunks(per)
                    .zip(results.chunks_mut(per))
                    .map(|(keys, part)| scope.spawn(move || run(keys, part)))
                    .collect::<Vec<_>>();
                for j in jobs {
                    j.join().unwrap_or_else(|e| std::panic::resume_unwind(e))?;
                }
                Some(())
            })?;
        }
        for (&idx, result) in offsets.iter().zip(results) {
            *grid.get_mut(idx)? = Some(result);
        }
        Some(())
    }

    fn position(&self, pass: &Passage, pos: usize, w: &mut Worker, win: &Windows) -> Option<Cell> {
        let mut result = [Peak::default(); 2];
        for (signal, pcm) in pass.signals.iter().enumerate() {
            let mut hits = [0usize; 2];
            let mut trials = [0usize; 2];
            for block in pcm.as_chunks::<{ 3 * LONG_LEN }>().0 {
                let scores = w.measure_frame(block.get(pos..pos + 2 * LONG_LEN)?, self.bands, win);
                for i in 0..2 {
                    hits[i] += scores[i].hits;
                    trials[i] += scores[i].trials;
                }
            }
            let ratios = [0, 1].map(|i| hits[i] as f64 / trials[i].max(1) as f64);
            for j in 0..2 {
                let p = Peak {
                    key: signal * LONG_LEN + pos,
                    rank: ratios[j],
                    score: ratios[0],
                };
                result[j] = if signal == 0 { p } else { result[j].better(p) };
            }
        }
        Some(result)
    }
}
