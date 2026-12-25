//! Explicit PNG export, independent of the report cache and analysis selection.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use flaccompagnon_services::spectrogram::{batch_directory, output_plan, PngExport};

use crate::args::{Args, PngTarget};
use crate::progress;

pub(crate) fn deduplicate_tracks(paths: &mut Vec<PathBuf>) {
    let mut parents = HashMap::new();
    let mut seen = HashSet::new();
    paths.retain(|path| {
        let Some((parent, name)) = path.parent().zip(path.file_name()) else {
            return true;
        };
        let parent = if parent.as_os_str().is_empty() {
            Path::new(".")
        } else {
            parent
        };
        // Aliases for the same folder share their output directory. Keep the
        // leaf name so a named track symlink still gets its own adjacent image.
        let directory = parents.entry(parent.to_path_buf()).or_insert_with(|| {
            parent
                .canonicalize()
                .unwrap_or_else(|_| parent.to_path_buf())
        });
        seen.insert(directory.join(name))
    });
}

pub(crate) fn export(args: &Args, paths: &[PathBuf], ffmpeg: Option<&str>) -> Result<(), String> {
    let Some(target) = &args.png else {
        return Ok(());
    };
    let settings = PngExport {
        replace_existing: args.force,
        ..Default::default()
    };
    let render = |input: &Path, output: &Path| {
        let label = format!("Rendering {}", input.display());
        progress::with_loading(&label, || settings.write(input, output, ffmpeg, &|| false))?;
        eprintln!("Saved {}", output.display());
        Ok::<_, String>(())
    };
    let mut failed = false;
    let mut record = |input: &Path, result: Result<(), String>| {
        if let Err(error) = result {
            eprintln!("{}: {error}", input.display());
            failed = true;
        }
    };
    match target {
        PngTarget::File(output) => {
            let [input] = paths else {
                return Err("--png requires exactly one audio file".into());
            };
            record(input, render(input, output));
        }
        PngTarget::BesideTracks => {
            for (input, name) in output_plan(paths, &|| false) {
                let result = batch_directory(&input)
                    .and_then(|directory| render(&input, &directory.join(name)));
                record(&input, result);
            }
        }
    }
    if failed {
        return Err("one or more spectrograms could not be exported".into());
    }
    Ok(())
}
