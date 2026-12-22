//! Persist small envelopes keyed by the exact source revision.

use flaccompagnon_core::{
    report::{open_regular_file, write_atomic_bytes},
    waveform::Waveform,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    io::Read,
    path::{Path, PathBuf},
    time::SystemTime,
};

const VERSION: &str = "v1-";
const MAX_BYTES: u64 = 65_536;
const MAX_ENTRIES: usize = 128;

#[derive(Clone, Debug, Eq, Hash, PartialEq, Serialize, Deserialize)]
pub(super) struct Stamp {
    pub(super) path: PathBuf,
    size: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64, i64, i64),
    #[cfg(not(unix))]
    created: Option<SystemTime>,
}

impl Stamp {
    pub(super) fn read(path: &Path) -> Result<Self, String> {
        let path = path.canonicalize().map_err(|error| error.to_string())?;
        let metadata = path.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() {
            return Err("Expected a regular audio file.".into());
        }
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        Ok(Self {
            path,
            size: metadata.len(),
            modified: metadata.modified().ok(),
            #[cfg(unix)]
            identity: (
                metadata.dev(),
                metadata.ino(),
                metadata.ctime(),
                metadata.ctime_nsec(),
            ),
            #[cfg(not(unix))]
            created: metadata.created().ok(),
        })
    }

    pub(super) fn cacheable(&self) -> bool {
        self.modified.is_some()
    }

    fn file(&self, dir: &Path) -> PathBuf {
        let mut key = DefaultHasher::new();
        self.hash(&mut key);
        dir.join(format!("{VERSION}{:016x}.json", key.finish()))
    }
}

#[derive(Serialize, Deserialize)]
struct Entry {
    stamp: Stamp,
    waveform: Waveform,
}

pub(super) fn get(dir: &Path, stamp: &Stamp) -> Option<Waveform> {
    if !stamp.cacheable() {
        return None;
    }
    let file = open_regular_file(&stamp.file(dir)).ok()?;
    let mut buffer = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut buffer).ok()?;
    if buffer.len() as u64 > MAX_BYTES {
        return None;
    }
    let entry: Entry = serde_json::from_slice(&buffer).ok()?;
    (entry.stamp == *stamp && valid(&entry.waveform)).then_some(entry.waveform)
}

pub(super) fn put(dir: &Path, stamp: &Stamp, waveform: &Waveform) {
    if !stamp.cacheable() || !valid(waveform) {
        return;
    }
    let entry = Entry {
        stamp: stamp.clone(),
        waveform: waveform.clone(),
    };
    let Ok(bytes) = serde_json::to_vec(&entry) else {
        return;
    };
    if bytes.len() as u64 <= MAX_BYTES
        && fs::create_dir_all(dir).is_ok()
        && write_atomic_bytes(&stamp.file(dir), &bytes).is_ok()
    {
        prune(dir);
    }
}

fn valid(waveform: &Waveform) -> bool {
    let count = waveform.peaks.len() as u128;
    let frames = u128::from(waveform.bucket_frames);
    let rate = u128::from(waveform.sample_rate);
    if count == 0
        || count > 2048
        || frames == 0
        || rate == 0
        || waveform
            .peaks
            .iter()
            .any(|peak| !peak.is_finite() || *peak < 0.)
    {
        return false;
    }
    // Both the duration (rounded down) and the bucket count (rounded up)
    // must describe at least one common positive number of source frames.
    let millis = u128::from(waveform.duration_ms);
    let min = (millis * rate).div_ceil(1000).max((count - 1) * frames + 1);
    let max = ((millis + 1) * rate)
        .div_ceil(1000)
        .saturating_sub(1)
        .min(count * frames);
    min <= max
}

fn prune(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<_> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let name = name.to_str()?;
            let key = name.strip_prefix(VERSION)?.strip_suffix(".json")?;
            if key.len() != 16 || !key.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            metadata
                .is_file()
                .then(|| (metadata.modified().ok(), entry.path()))
        })
        .collect();
    let excess = files.len().saturating_sub(MAX_ENTRIES);
    if excess == 0 {
        return;
    }
    files.sort_unstable();
    for (_, path) in files.into_iter().take(excess) {
        let _ = fs::remove_file(path);
    }
}
