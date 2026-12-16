//! FLAC integrity checks that do not run the authenticity detection pipeline.

use std::collections::BTreeMap;
use std::path::PathBuf;

use flaccompagnon_core::{
    decode::{is_flac_source, verify_flac_md5},
    FileAnalysis, FlacMd5Status,
};

use crate::{args::Args, display::flac_md5_label, progress, reports};

pub(crate) fn check_failed(status: Option<&FlacMd5Status>) -> bool {
    matches!(
        status,
        Some(FlacMd5Status::Mismatch | FlacMd5Status::Error(_))
    )
}

pub(crate) fn run(
    paths: &[PathBuf],
    cached: &BTreeMap<PathBuf, FileAnalysis>,
    args: &Args,
) -> Result<(), String> {
    let mut failed = false;
    for (index, path) in paths.iter().enumerate() {
        let existing = cached.get(&reports::path_key(path)).filter(|file| {
            reports::matches_requested(file, path, args)
                && matches!(
                    file.flac_md5,
                    Some(FlacMd5Status::Match | FlacMd5Status::NoSignature)
                )
        });
        let status = if let Some(file) = existing {
            eprintln!(
                "  ▸ [{}/{}] Reusing {}",
                index + 1,
                paths.len(),
                path.display()
            );
            file.flac_md5.clone()
        } else {
            progress::with_analysis(path, index, paths.len(), || match is_flac_source(path) {
                Ok(true) => Some(
                    verify_flac_md5(path, args.verify_flac_md5)
                        .unwrap_or_else(|error| FlacMd5Status::Error(error.to_string())),
                ),
                Ok(false) => None,
                Err(error) => Some(FlacMd5Status::Error(error.to_string())),
            })
        };
        failed |= check_failed(status.as_ref());
        println!("  FLAC MD5: {}", flac_md5_label(status.as_ref()));
    }
    if failed {
        Err("one or more FLAC integrity checks failed".into())
    } else {
        Ok(())
    }
}
