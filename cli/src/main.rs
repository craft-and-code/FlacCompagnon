//! Standalone entry point for the same analysis and report schema as the app.

use std::path::Path;

mod args;
mod display;
mod integrity;
mod progress;
mod reports;
mod spectrograms;

use args::{help, Args, PngTarget};
use flaccompagnon_core::{self as core, is_supported_audio, ScanOptions};

fn ffmpeg_on_path() -> Option<String> {
    if let Ok(explicit) = std::env::var("FLACCOMPAGNON_FFMPEG") {
        if Path::new(&explicit).is_file() {
            return Some(explicit);
        }
    }
    let path = std::env::var_os("PATH")?;
    for folder in std::env::split_paths(&path) {
        let candidate = folder.join(if cfg!(windows) {
            "ffmpeg.exe"
        } else {
            "ffmpeg"
        });
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    None
}

fn run(mut args: Args) -> Result<(), String> {
    // The shared scan deliberately skips unusable entries. Scripts need a
    // failure status for paths they supplied explicitly, even with a report.
    let requested = args.targets.len();
    args.targets.retain(|target| {
        let path = Path::new(target);
        let accessible = path.metadata().and_then(|metadata| {
            if metadata.is_dir() {
                // A directory's metadata can be readable when its contents are not.
                std::fs::read_dir(path)?;
            } else if !metadata.is_file() || !is_supported_audio(path) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    "expected a supported audio file or folder",
                ));
            }
            Ok(())
        });
        if let Err(error) = accessible {
            eprintln!("{target}: could not access input path: {error}");
            return false;
        }
        true
    });
    if args.targets.is_empty() {
        return Err("no usable input paths".into());
    }
    let unavailable = args.targets.len() < requested;
    analyze(args)?;
    if unavailable {
        return Err("one or more input paths could not be used".into());
    }
    Ok(())
}

fn analyze(mut args: Args) -> Result<(), String> {
    if args.json.is_some() || args.json_layout.is_some() {
        reports::resolve_report_paths(&mut args)?;
    }
    let mut paths = progress::with_loading("Finding audio files…", || {
        core::gather_targets(&args.targets, args.recursive)
    });
    if paths.is_empty() {
        return Err("no supported audio files found".into());
    }
    if matches!(args.png, Some(PngTarget::BesideTracks)) {
        spectrograms::deduplicate_tracks(&mut paths);
    }
    let options = ScanOptions {
        recursive: args.recursive,
        verify_flac_md5: args.verify_flac_md5,
        ffmpeg: args.ffmpeg.clone().or_else(ffmpeg_on_path),
    };
    let export_images = || spectrograms::export(&args, &paths, options.ffmpeg.as_deref());
    if args.png_only() {
        return export_images();
    }
    let groups = reports::groups(&paths, &args);
    let destinations: Vec<_> = groups
        .iter()
        .filter_map(|(_, _, dest)| dest.as_deref())
        .collect();
    for destination in &destinations {
        core::report::validate_destination(destination)
            .map_err(|error| format!("{}: {error}", destination.display()))?;
    }
    let cached = progress::with_loading("Reading saved results…", || {
        reports::cached(&paths, &destinations, &args)
    })?;
    // Keep reports and integrity checks available when individual images fail.
    // A cached analysis does not contain the time-resolved PNG data.
    let images = export_images();
    if args.md5_only() {
        return integrity::run(&paths, &cached, &args).and(images);
    }
    let mut analysis_failed = false;
    let mut integrity_failed = false;
    let total = paths.len();
    for (folder, paths, destination) in groups {
        let mut files = Vec::with_capacity(paths.len());
        let mut changed = false;
        for (index, path) in paths.iter().enumerate() {
            let existing = cached
                .get(&reports::path_key(path))
                .filter(|file| reports::matches_requested(file, path, &args));
            let file = if let Some(saved) = existing {
                eprintln!(
                    "  ▸ [{}/{}] Reusing {}",
                    index + 1,
                    paths.len(),
                    path.display()
                );
                let mut file = saved.clone();
                // Fresh analyses already have profile-specific coverage and
                // explanations. Only a cached report may need narrowing.
                file.restrict_to(args.selection());
                changed |= file.analyses_run != saved.analyses_run;
                if destination.is_some() {
                    file.path = path.to_string_lossy().into_owned();
                    file.file_name = path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned();
                }
                file
            } else {
                changed = true;
                progress::with_analysis(path, index, paths.len(), || {
                    core::analyze_file_selected(path, &options, args.selection())
                })
            };
            if args.show_results || !args.analyses.is_empty() {
                display::heading(path, &args, total);
                display::display(&file, &args);
            }
            if let Some(error) = &file.error {
                eprintln!("{}: {error}", path.display());
                analysis_failed = true;
            } else {
                integrity_failed |= integrity::report_failure(path, file.flac_md5.as_ref());
            }
            files.push(file);
        }
        if args.selection().enabled(core::AnalysisKind::Loudness) {
            progress::with_loading("Measuring album loudness…", || {
                core::album_loudness::analyze(&mut files, &|| false)
            })?;
        }
        let report = core::folder_report(&folder, files);
        if let Some(dest) = destination {
            if changed || reports::snapshot_changed(&dest, &report)? {
                core::report::write_json(&dest, &report)
                    .map_err(|error| format!("{}: {error}", dest.display()))?;
                eprintln!("Saved {}", dest.display());
            }
        }
    }
    if analysis_failed {
        return Err("one or more files could not be analyzed".into());
    }
    if integrity_failed {
        return Err(integrity::FAILURE.into());
    }
    images
}

fn main() {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    if matches!(raw.as_slice(), [arg] if arg == "--version" || arg == "-V" || arg == "-v") {
        println!("flaccompagnon {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    match Args::parse(raw) {
        Ok(None) => help(),
        Ok(Some(args)) => {
            if let Err(error) = run(args) {
                eprintln!("flaccompagnon: {error}");
                std::process::exit(1);
            }
        }
        Err(error) => {
            eprintln!("flaccompagnon: {error}\nUse --help for usage.");
            std::process::exit(2);
        }
    }
}
