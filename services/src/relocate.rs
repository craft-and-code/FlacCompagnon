//! Finding files that moved: matching a listing's stale paths against a folder
//! the user points at.
//!
//! # Why by file name, and why a suffix score
//!
//! A saved report records absolute paths. Move the library, restore it from a
//! backup, plug the drive in on another machine, and every path in the report
//! is wrong while every *file* is fine. The information that survives all of
//! those is the file name and the tail of its folder structure.
//!
//! Matching on the name alone is not enough: a discography holds a dozen
//! `01 Intro.flac`. So candidates are ranked by how many trailing path
//! components they share with the old path — `Rammstein/Reise/01 Intro.flac`
//! beats `Various/Hits/01 Intro.flac` when relocating the former, and no
//! shared parent at all still matches when there is only one candidate.
//!
//! This is deliberately per-file rather than a single "old prefix → new
//! prefix" rewrite. A listing assembled from several folders — the mixtape
//! case — has no common prefix to rewrite, but each of its files can still be
//! found on its own.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

/// One file's move: where the listing thought it was, and where it is now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Relocation {
    /// The stale path, exactly as the listing holds it.
    pub from: String,
    /// The path found under the folder the user chose.
    pub to: String,
}

struct Candidate<'a> {
    path: &'a str,
    parts: Vec<String>,
}

/// Match each of `missing` against the files under `root`.
///
/// Only unambiguous, same-name matches with distinct destinations are returned.
/// A file with no candidate is absent from the result. The caller reports
/// how many were found rather than failing the whole operation. That matters for a listing
/// spanning several folders: pointing at one of them should fix that folder's
/// files and leave the rest alone.
///
/// `candidates` is every path under the chosen folder — taking it as an
/// argument rather than walking the disk here keeps this crate free of the
/// directory traversal (and the traversal's error handling), and lets the
/// unit tests work on paths that never existed.
pub fn match_moved_files(missing: &[String], candidates: &[PathBuf]) -> Vec<Relocation> {
    // Indexed by file name: the one part of a path a move cannot change.
    let mut by_name: HashMap<String, Vec<Candidate<'_>>> = HashMap::new();
    for path in candidates {
        let (Some(text), Some(name)) = (path.to_str(), path.file_name().and_then(|n| n.to_str()))
        else {
            continue;
        };
        by_name
            .entry(name.to_lowercase())
            .or_default()
            .push(Candidate {
                path: text,
                parts: path_parts(path),
            });
    }

    let mut claims = HashMap::new();
    let mut out = Vec::new();
    for from in missing {
        // Absolute Unix paths can contain a literal backslash. Reports from
        // Windows also need their other separator recognized on Unix.
        let posix = from.starts_with('/');
        let mut components = from.split(|ch| ch == '/' || (!posix && ch == '\\'));
        let Some(name) = components.next_back().filter(|name| !name.is_empty()) else {
            continue;
        };
        let name = name.to_lowercase();
        let Some(options) = by_name.get(&name) else {
            continue;
        };
        let mut old_parts: Vec<_> = components
            .filter(|part| !part.is_empty())
            .map(str::to_lowercase)
            .collect();
        old_parts.push(name);
        let mut best: Option<(&str, usize)> = None;
        let mut tied = false;
        for candidate in options {
            let score = shared_suffix(&old_parts, &candidate.parts);
            match best {
                Some((_, current)) if score < current => {}
                Some((_, current)) if score == current => tied = true,
                _ => {
                    best = Some((candidate.path, score));
                    tied = false;
                }
            }
        }
        let Some((best, _)) = best else {
            continue;
        };
        // A tied folder suffix carries no evidence for choosing one track
        // over another. Leave the row missing rather than silently changing
        // its playback and tag-editing target to an unrelated album.
        if tied {
            continue;
        }
        // A file found at its original path has reappeared rather than moved.
        if best != from {
            *claims.entry(best).or_insert(0) += 1;
            out.push(Relocation {
                from: from.clone(),
                to: best.to_string(),
            });
        }
    }
    // Two old rows cannot both describe the same file in the relocated listing.
    out.retain(|relocation| claims.get(relocation.to.as_str()) == Some(&1));
    out
}

// Native candidates use the platform's own component boundaries.
fn path_parts(path: &Path) -> Vec<String> {
    path.components()
        .filter(|part| *part != Component::RootDir)
        .filter_map(|part| part.as_os_str().to_str())
        .map(str::to_lowercase)
        .collect()
}

/// Count matching trailing components, including the file name.
fn shared_suffix(a: &[String], b: &[String]) -> usize {
    a.iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(x, y)| x == y)
        .count()
}

#[cfg(test)]
#[path = "../tests/unit/relocate.rs"]
mod tests;
