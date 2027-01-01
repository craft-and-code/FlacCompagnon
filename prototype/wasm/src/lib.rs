//! Shared benchmark settings and report serialization.
use flaccompagnon_core::{
    report::build_json, selection::ANALYSES, AnalysisSelection, FileAnalysis, FolderReport,
};

#[cfg(target_arch = "wasm32")]
mod browser;

/// The streaming comparison disables the entire authenticity group.
pub fn checks(full: bool) -> Result<AnalysisSelection, String> {
    AnalysisSelection::from_names(
        ANALYSES
            .iter()
            .copied()
            .filter(|&check| full || check != "authenticity"),
    )
}

/// Use the CLI's precision and report format on both benchmark paths.
pub fn snapshot(result: FileAnalysis) -> Result<String, String> {
    build_json(&FolderReport {
        root: String::new(),
        files: vec![result],
        has_flac: true,
    })
    .map_err(|e| e.to_string())
}
