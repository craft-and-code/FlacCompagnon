//! Publish measurements only after every pass reads one stable source revision.

use super::{analyze_contents, record::skeleton};
use crate::hash::{same_file_and_mtime, same_source};
use crate::{AnalysisKind, AnalysisSelection, FileAnalysis, ScanOptions};
use std::{fs::Metadata, path::Path};

enum SourceChange {
    ChangeTime,
    IdentityOrModification,
}

pub(super) fn analyze_selected_cancellable(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> FileAnalysis {
    crate::parallel::with_worker(cancelled, || {
        let analyze = || analyze_once(path, opts, selection, cancelled);
        let result = match analyze() {
            // macOS may add file access attributes while opening a file. A change
            // time alone could also be a write that restored mtime, so discard
            // the first attempt and measure the current bytes again from scratch.
            Err(SourceChange::ChangeTime) if !cancelled() => analyze(),
            result => result,
        };
        result.unwrap_or_else(|_| {
            let (mut refreshed, _) = skeleton(path, false, cancelled);
            refreshed.error = Some(
                "Audio source changed during analysis. Add the file again to reanalyze it.".into(),
            );
            refreshed.restrict_to(selection);
            refreshed
        })
    })
    .unwrap_or_else(|| {
        let (record, _) = skeleton(path, false, cancelled);
        analyze_contents(path, opts, selection, &|| true, record)
    })
}

fn analyze_once(
    path: &Path,
    opts: &ScanOptions,
    selection: AnalysisSelection,
    cancelled: &(dyn Fn() -> bool + Sync),
) -> Result<FileAnalysis, SourceChange> {
    let fingerprints = selection.enabled(AnalysisKind::Fingerprints) && !cancelled();
    super::stage::enter(super::stage::Stage::Fingerprinting);
    let (record, before) = skeleton(path, fingerprints, cancelled);
    let check = || check_source(path, before.as_ref().filter(|meta| meta.is_file()));
    check()?;
    let result = analyze_contents(path, opts, selection, cancelled, record);
    check()?;
    Ok(result)
}

fn check_source(path: &Path, before: Option<&Metadata>) -> Result<(), SourceChange> {
    let Some(before) = before else {
        return Ok(());
    };
    let after = path
        .metadata()
        .map_err(|_| SourceChange::IdentityOrModification)?;
    if same_source(before, &after) {
        Ok(())
    } else if same_file_and_mtime(before, &after) {
        Err(SourceChange::ChangeTime)
    } else {
        Err(SourceChange::IdentityOrModification)
    }
}
