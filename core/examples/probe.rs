//! Run the transcoding detectors on one real file and print what they found.
//!
//! Not a test: it asserts nothing, it needs a file that cannot live in the
//! repository, and it takes seconds to minutes. Keeping it in `tests/` meant
//! it sat in every `cargo test` run as a permanently `ignored` line, which is
//! noise — an example is what Cargo has for a program you run by hand.
//!
//! ```text
//! cargo run --release -p flaccompagnon-core --example probe -- "/path/to/track.flac"
//! ```
//!
//! It prints the raw likelihood, the winning alignment and the verdict for
//! **both** codecs, which is what you want when the app's Detection column
//! says something surprising: it runs the same detector code without going
//! through the Tauri binary, so it separates "the algorithm is wrong" from
//! "the app I am running was built before the algorithm changed".

use std::path::PathBuf;

use flaccompagnon_core::decode::decode_to_pcm;
use flaccompagnon_core::transcode::{mp3, search, AacParams, Mp3Params};

use flaccompagnon_core::pipeline::transcode::deinterleave;

fn main() {
    let Some(arg) = std::env::args().nth(1) else {
        eprintln!(
            "usage: cargo run --release -p flaccompagnon-core --example probe -- <audio file>"
        );
        std::process::exit(2);
    };
    let path = PathBuf::from(arg);

    let pcm = match decode_to_pcm(&path) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("could not decode {}: {e}", path.display());
            std::process::exit(1);
        }
    };
    let Some(channels) = deinterleave(&pcm.samples, pcm.channels) else {
        eprintln!("No audio samples");
        std::process::exit(1);
    };
    drop(pcm.samples);
    println!(
        "\nfile      : {}\nrate      : {} Hz, {} channel(s), {} frames\n",
        path.display(),
        pcm.sample_rate,
        pcm.channels,
        channels.first().map(|c| c.len()).unwrap_or(0),
    );

    let aac_params = AacParams::default();
    let mp3_params = Mp3Params::default();
    let never = || false;

    // Each channel on its own first. `detect` takes the best of L/R/M/S,
    // which hides *which* signal carried the finding — and if one of them is
    // producing nonsense, the maximum hides that too.
    for (i, ch) in channels.iter().enumerate() {
        let one = vec![ch.clone()];
        match mp3::detect(&one, pcm.sample_rate, &mp3_params, &never) {
            Some(e) => println!(
                "MP3 channel {i}: L = {:.4}  offset = {:4}  -> {}",
                e.likelihood,
                e.offset,
                if e.detected { "TRANSCODED" } else { "clean" }
            ),
            None => println!("MP3 channel {i}: no answer"),
        }
    }
    println!();

    let started = std::time::Instant::now();
    let Ok(result) = search(
        &channels,
        pcm.sample_rate,
        None,
        &aac_params,
        &mp3_params,
        &never,
    ) else {
        eprintln!("No codec search result at this rate");
        std::process::exit(1);
    };
    let elapsed = started.elapsed().as_secs_f64();

    let show =
        |name: &str, e: Option<flaccompagnon_core::transcode::TranscodeEvidence>, lambda: f64| {
            match e {
                Some(e) => println!(
                    "{name:4}: L = {:.4}  (λ = {lambda})  offset = {:4}  ->  {}",
                    e.likelihood,
                    e.offset,
                    if e.detected { "TRANSCODED" } else { "clean" },
                ),
                // Not "clean": the detector never ran. An untabulated sample rate
                // (anything but 32/44.1/48 kHz) or a file too short lands here.
                None => {
                    println!("{name:4}: no answer — unsupported rate or file too short")
                }
            }
        };
    show("AAC", result.aac, aac_params.significance);
    show("MP3", result.mp3, mp3_params.significance);
    if let Some(confidence) = result.aac_confidence {
        println!("AAC stability: {}", confidence.name());
    }
    println!("Combined search: {elapsed:.2} s");
}
