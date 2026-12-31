//! FLAC integrity checks that do not run the authenticity detection pipeline.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use flaccompagnon_core::{
    decode::{is_flac_source, verify_flac_md5},
    FileAnalysis, FlacMd5Status,
};

use crate::{args::Args, display, progress, reports};

pub(crate) const FAILURE: &str = "one or more FLAC integrity checks failed";

pub(crate) fn report_failure(path: &Path, status: Option<&FlacMd5Status>) -> bool {
    match status {
        Some(FlacMd5Status::Mismatch) => eprintln!("{}: FLAC MD5 mismatch", path.display()),
        Some(FlacMd5Status::Error(error)) => {
            eprintln!("{}: FLAC MD5 check error: {error}", path.display());
        }
        _ => return false,
    }
    true
}

pub(crate) fn run(
    paths: &[PathBuf],
    cached: &BTreeMap<PathBuf, FileAnalysis>,
    args: &Args,
) -> Result<(), String> {
    let mut failed = false;
    let statuses = progress::analyze(
        paths,
        |path| {
            let file = cached.get(&reports::path_key(path))?;
            (reports::matches_requested(file, path, args)
                && matches!(
                    file.flac_md5,
                    Some(FlacMd5Status::Match | FlacMd5Status::NoSignature)
                ))
            .then(|| file.flac_md5.clone())
        },
        |path| match is_flac_source(path) {
            Ok(true) => Some(
                verify_flac_md5(path, args.verify_flac_md5)
                    .unwrap_or_else(|error| FlacMd5Status::Error(error.to_string())),
            ),
            Ok(false) => None,
            Err(error) => Some(FlacMd5Status::Error(error.to_string())),
        },
    );
    for (path, status) in paths.iter().zip(statuses) {
        failed |= report_failure(path, status.as_ref());
        display::heading(path, args, paths.len());
        println!("  FLAC MD5: {}", display::flac_md5_label(status.as_ref()));
    }
    if failed {
        Err(FAILURE.into())
    } else {
        Ok(())
    }
}
