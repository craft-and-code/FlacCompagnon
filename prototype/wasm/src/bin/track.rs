//! Benchmark the same track API as the CLI, excluding the separate album pass.
use flaccompagnon_core::{analyze_file_selected, with_stage_hook, ScanOptions};
use std::{env, path::PathBuf, time::Instant};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args_os().skip(1);
    let path = PathBuf::from(args.next().ok_or("Expected a FLAC path")?);
    let full = match args.next().as_deref().and_then(|s| s.to_str()) {
        Some("full") => true,
        Some("stream") => false,
        _ => return Err("Expected full or stream".into()),
    };
    let checks = flaccompagnon_web_prototype::checks(full)?;
    let started = Instant::now();
    let row = with_stage_hook(
        move |stage| eprintln!("{} {:?}", stage.id(), started.elapsed()),
        || analyze_file_selected(&path, &ScanOptions::default(), checks),
    );
    if let Some(error) = &row.error {
        return Err(error.clone().into());
    }
    let json = flaccompagnon_web_prototype::snapshot(row)?;
    eprintln!("elapsed_ms {}", started.elapsed().as_secs_f64() * 1000.);
    println!("{json}");
    Ok(())
}
