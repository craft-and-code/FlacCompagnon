//! Which step of [`analyze_file`](super::analyze_file) the current thread is in.
//!
//! A batch runs one file per worker thread, so a thread-local hook is enough
//! for a front end to show "Decoding" or "Transcoding search" beside each
//! file without threading a callback through every analysis signature. With
//! no hook installed, reporting a stage costs one thread-local read.

use std::cell::RefCell;

/// A step of the single-file pipeline, in the order they run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    /// Size, modification time and the whole-file fingerprints.
    Fingerprinting,
    /// Opening the file and choosing a decode path.
    Probing,
    /// The single decode pass with every streaming measurement.
    Decoding,
    /// The AAC/MP3 codec lattice search, after decoding.
    TranscodingSearch,
}

impl Stage {
    /// Stable identifier for serialization to the front end.
    pub fn id(self) -> &'static str {
        match self {
            Stage::Fingerprinting => "fingerprinting",
            Stage::Probing => "probing",
            Stage::Decoding => "decoding",
            Stage::TranscodingSearch => "transcoding_search",
        }
    }
}

type Hook = Box<dyn Fn(Stage)>;

thread_local! {
    static HOOK: RefCell<Option<Hook>> = const { RefCell::new(None) };
}

/// Run `work` with `hook` told about every stage it enters on this thread.
/// The previous hook, if any, is restored afterwards.
pub fn with_stage_hook<R>(hook: impl Fn(Stage) + 'static, work: impl FnOnce() -> R) -> R {
    let previous = HOOK.with(|slot| slot.replace(Some(Box::new(hook))));
    struct Restore(Option<Option<Hook>>);
    impl Drop for Restore {
        fn drop(&mut self) {
            let previous = self.0.take().flatten();
            HOOK.with(|slot| *slot.borrow_mut() = previous);
        }
    }
    let _restore = Restore(Some(previous));
    work()
}

pub(crate) fn enter(stage: Stage) {
    HOOK.with(|slot| {
        if let Some(hook) = slot.borrow().as_ref() {
            hook(stage);
        }
    });
}

#[cfg(test)]
#[path = "../../tests/unit/pipeline/stage.rs"]
mod tests;
