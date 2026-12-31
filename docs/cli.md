# Using the command line

The **CLI** is FlacCompagnon without the graphical window: type a command in Terminal or PowerShell, give it a file or folder, and read the results there. It uses the same Rust analysis engine and the same JSON report schema as the desktop app. It reads your audio without changing it.

The CLI can analyze several files at once within a report group. File analysis and the AAC/MP3 searches share the same thread limit. Progress lines identify jobs as they start. The terminal bar counts completed files. Results and exported rows keep the scan order.

With `-a flac-md5` alone and no export options, the CLI decodes and verifies FLAC integrity only. It skips spectral analyses, transcoding detection and whole-file fingerprints. A failed MD5 comparison or decode returns a nonzero exit status. Other explicit selections also run only their requested measurements. JSON output keeps the complete analysis. Native and Ogg FLAC are admitted by their actual codec, including `.oga`/`.ogg` files. When verification is enabled, the CLI checks a retained FLAC whose report only recorded the presence of a signature. Qualified 32-bit native FLAC uses the same original-integer verifier when the fused analysis reader cannot decode it. Integrity-only checks always call the Rust `flaccompagnon-core` verifier; an installed `flac` executable is not invoked.

## Install and check

On the [GitHub Releases page](https://github.com/craft-and-code/FlacCompagnon/releases), choose a standalone archive named `FlacCompagnon-CLI_<version>_<platform>.tar.gz` or `.zip`. The graphical application files begin with `FlacCompagnon-App`, so the two downloads are distinguishable at a glance. The platforms are macOS Apple Silicon, Linux x86_64 and Windows x64.

Extract the archive. In its folder, run:

```sh
# macOS or Linux
./flaccompagnon --help
./flaccompagnon --version
```

```powershell
# Windows PowerShell
.\flaccompagnon.exe --help
.\flaccompagnon.exe --version
```

The examples below assume the executable's folder has been added to your `PATH`. Otherwise replace `flaccompagnon` with `./flaccompagnon`, `.\flaccompagnon.exe`, or its full path. On macOS, follow the release's first-launch instructions if the system blocks this unsigned build.

## Analyze your first file

```sh
flaccompagnon "Music/Album/01 - Track.flac"
```

Progress and errors go to stderr. Use `--show-results` to print each file path and its measurements to stdout. A dash (—) marks a missing reading. With `-a` alone, a single file prints just the requested measurements. Batches include the path above each result. An animated loader appears during file discovery and decoding in an interactive terminal. Quote paths containing spaces.

To scan an album, including its subfolders:

```sh
flaccompagnon "Music/Album"
```

You can mix several files and folders. To inspect only the named folder level:

```sh
flaccompagnon "Music/Album A" "Music/Album B" --no-recursive
```

## Choose the analyses to run

```sh
flaccompagnon "Music/Album" --analysis loudness
flaccompagnon "Music/Album" --analysis phase --analysis hf-stereo
flaccompagnon "Music/Album" -a clipping,clicks,dropouts
```

**Without a JSON export, selection controls execution as well as terminal output.** Only the requested measurements and their necessary dependencies run. Commas and repeated `--analysis` options combine any number of measurements. For example, `-a flac-md5,loudness` decodes once to verify audio integrity and measure loudness, without spectral or transcoding analysis. A scan with no selection runs every analysis unless only PNGs are requested. `--json` and `--json-layout` require every analysis and cannot be combined with `--analysis` (`-a`). The CLI rejects this combination before scanning with exit code 2; it does not silently expand your selection.

| Name           | Terminal results                                                   |
| -------------- | ------------------------------------------------------------------ |
| `authenticity` | Authenticity summary and detection details                         |
| `bit-depth`    | Declared and effective bit depth                                   |
| `spectrum`     | Spectral cutoff, bitrate and estimated bitrate                     |
| `stereo`       | Dual mono and channel balance                                      |
| `phase`        | Global correlation, polarity and local/band phase                  |
| `hf-stereo`    | High-frequency stereo measurement                                  |
| `clipping`     | Clip events, sample peak and true peak                             |
| `loudness`     | Integrated LUFS, M/S maxima and LRA                                |
| `dynamics`     | DR, whole-track RMS (dBFS) and crest factor (dB)                   |
| `noise-floor`  | [Quiet-passage noise estimate and window coverage](noise-floor.md) |
| `clicks`       | Suspected impulse count (the app column is called Impulses)        |
| `dropouts`     | Suspected dropout count                                            |
| `dc-offset`    | Channel DC offsets                                                 |
| `flac-md5`     | FLAC audio signature status                                        |
| `fingerprints` | Whole-file MD5 and CRC32                                           |

## Export PNG spectrograms

To archive a track with its [spectrogram](spectrograms.md) and a full report, run both exports together.

```sh
flaccompagnon "01 - Track.flac" --png "01 - Track.png" --json "01 - Track.json"
flaccompagnon "Music/Album" --spectrograms --json-layout album
```

- **`--png PATH`** accepts one audio file. Choose a filename ending in `.png` in an existing folder.
- **`--spectrograms`** accepts files and folders. Each track gets a PNG in the adjacent `spectrograms/` folder. Names match the desktop app, including numbered suffixes for duplicate stems. Use `--no-recursive` to skip subfolders.

For just the image, run `flaccompagnon track.flac --png track.png`. Both image options alone skip analysis checks. Add `--show-results` for all terminal results or `-a dynamics` for selected measurements. A JSON export always requires all checks. The renderer reads the audio even when a report can be reused. It uses the standard blue 1200 × 627 plot, plus margins and labels, independently of desktop preferences.

Existing images are protected by default. Choose a different path or use `--force` to allow replacement. This option also forces a fresh analysis when checks are requested. Each PNG is written atomically. A failed render preserves any previous image. Other tracks and the requested report can still succeed, so check the exit code.

## Save and reopen a JSON report

```sh
flaccompagnon "Music/Album" --json "Music/Album/FlacCompagnon.json"
```

`--json` requires a **file path with a `.json` extension**, not just a folder or a flag. The parent folder must already exist. Valid measurements in existing reports are reused when audio size and modification time agree. Add `--force` to reanalyze and replace the chosen report. A malformed destination requires `--force`. This command produces one report covering all selected audio files; use `--json-layout album` or `--json-layout artist` to split several albums into separate reports.

When a scan needs the spectrum, including for authenticity, the CLI checks earlier reports for a measured rolloff. Reports from before the short-window taper also need at least 8192 samples per channel. If the required evidence is missing, the CLI recalculates the result. Current reports can be reused even for very short or silent tracks.

Symbolic links and special files are refused as destinations, even with `--force`. Reports are replaced atomically, so a failed write does not truncate the previous report. JSON reports are limited to 64 MiB at import and export. The CLI saves reports without indentation when that brings them within the limit. Cache discovery skips unusable neighbouring JSON files.

The schema is the desktop app's complete, versioned `flaccompagnon-report` format. Drop the JSON onto the desktop results list to reopen the saved analysis without re-decoding the audio. Saved reports store absolute audio paths, including when you scan a relative path such as `./Album`. A report is a snapshot: it does not update itself after audio is edited, and saved paths can become stale when files move. See [file fingerprints](fingerprints.md) for identity and relocation limits.

JSON exports always require all analyses. To display the complete measurements while saving them, use `--show-results`:

```sh
flaccompagnon "Music/Album" --show-results -j "Music/Album/FlacCompagnon.json"
```

## Analysis reports with Aède

[Aède](https://craft-and-code.github.io/aede/) is a Rust music-library catalog. It organizes tracks and metadata and integrates the FlacCompagnon engine directly. It does not need to launch this executable.

With an Aède version that includes the integration, first catalog the files, then analyze them:

```sh
aede scan "Music"
aede analyze "Music" --json
```

Aède analyzes cataloged tracks and writes one `<album>.json` per album, using its catalog grouping (including multi-disc releases). Reports can be saved in album or artist folders, according to the chosen `--json-layout album|artist` option; `--json` defaults to album folders. An existing report can be imported with `aede import "Music/Album/FlacCompagnon.json"`. Consult Aède's README for its version-specific options.

## DSD and FFmpeg

PCM and supported DSD profiles use the native decoder. Other supported uncompressed DSD rates can use FFmpeg for decoding. The PNG renderer runs in Rust.

```sh
flaccompagnon "Music/DSD Album" --ffmpeg "/opt/homebrew/bin/ffmpeg"
```

Discovery uses the explicit `--ffmpeg` path first, then the `FLACCOMPAGNON_FFMPEG` environment variable, then `PATH`. The CLI reads title and artist tags for the PNG without modifying the audio.

## Option reference

```text
flaccompagnon [OPTIONS] <FILE|FOLDER>...
```

| Option                        | Effect                                                                    |
| ----------------------------- | ------------------------------------------------------------------------- |
| `-a, --analysis NAME`         | Run selected analyses; repeat or separate names with commas               |
| `--show-results`              | Print terminal measurements (default: progress only)                      |
| `--png PATH`                  | Save the spectrogram of one audio file as a PNG                           |
| `--spectrograms`              | Write one PNG per track in adjacent `spectrograms/` folders               |
| `--force`                     | Reanalyze files and allow replacing reports and PNGs                      |
| `--json-layout album\|artist` | Save one report per album in its folder or parent                         |
| `-j, --json PATH`             | Run all analyses and write the complete JSON report                       |
| `--recursive`                 | Include subfolders (default)                                              |
| `--no-recursive`              | Stay at the named folder level                                            |
| `--no-flac-md5`               | Read stored FLAC signatures without verifying decoded audio against them  |
| `--ffmpeg PATH`               | Choose the FFmpeg executable for DSD decoding                             |
| `-h, --help`                  | Print help                                                                |
| `-v, -V, --version`           | Print the version (use on its own)                                        |
| `--`                          | Treat all remaining arguments as paths, including names starting with `-` |

## Exit codes and automation

| Code | Meaning                                                    |
| ---- | ---------------------------------------------------------- |
| `0`  | Processing completed without file errors                   |
| `1`  | An input path, audio analysis, report or PNG export failed |
| `2`  | Invalid command-line arguments                             |

An explicitly named path that is missing, inaccessible or an unsupported file causes exit code 1. The CLI reports the path on stderr and processes the available inputs. A JSON report may still contain the results for those inputs. Directory scans continue to skip unsupported files and broken links discovered inside the folder.

If the decoded FLAC audio differs from the stored signature, stderr identifies the path and reports `FLAC MD5 mismatch` even without `--show-results`. The command exits with code 1. Other measurements remain available in the JSON report.

An authenticity finding or a clipping event does **not** cause exit code 1. Inspect the JSON results if a script needs to react to those findings. A report may contain error entries and still be written before the process exits with code 1. This includes a FLAC integrity check error even if the remaining measurements succeeded. Do not treat its existence alone as success.

## Build from source and use the Rust library

From the repository root, with Rust installed:

```sh
cargo build --release -p flaccompagnon-cli
./target/release/flaccompagnon --help
```

On Windows the executable is `target\release\flaccompagnon.exe`. This build does not require the Tauri desktop runtime. Other Rust software can depend on the `flaccompagnon-core` crate directly; its functions and report types are documented in [Rustdoc](https://craft-and-code.github.io/FlacCompagnon/doc/). A Git dependency needs a pushed commit or tag; it does not need to wait for release binaries to finish building.

## Reuse results and choose report placement

```sh
flaccompagnon "Music/Artist" --json-layout album
flaccompagnon "Music/Artist" --json-layout artist
flaccompagnon "Music/Artist" --json-layout album --force
flaccompagnon "Music/Album" --show-results
```

`album` saves `<album>.json` inside each album folder; `artist` saves the same separate album reports in their parent folder. Audio files are grouped by directory; numbered `CD`, `Disc` and `Disk` subfolders share their parent album. The CLI resolves directory aliases before grouping audio, so different paths to the same album produce one report. This filesystem grouping does not use tags. `--json-layout` enables saving and cannot be combined with `--json PATH` or `--analysis`.

Even without saving, existing FlacCompagnon reports beside albums or in their parent folders can supply successful results. Files absent from reports, changed files and previous errors are analyzed. Cached measurements require a matching path, size and full modification timestamp. Reports that store only whole seconds stay readable and are refreshed when their tracks are analyzed. Use `--force` if the metadata stayed unchanged despite an audio edit or to recompute with a newer engine. `--analysis` also enables terminal results and filters their fields.

Older reports remain readable. A bit-depth or authenticity scan refreshes 24-bit rows with a missing or outdated `bit_depth_revision`. The terminal shows an estimate as `≈16` and an unknown depth as `—`.

For decoded APE, WavPack and Musepack, cache reuse requires only the checks supported by the recorded profile. APE and WavPack with original integer samples still require effective depth and authenticity results when requested.

The `dynamics` check includes `rms_dbfs` and `crest_factor_db`. A new scan refreshes rows with an older or missing `signal_revision` when you request dynamics or a multichannel spectrum, including its use in authenticity checks. Opening a saved JSON alone preserves its original measurements.

Aède accepts the same `--force`, `--show-results` and `--json-layout album|artist` options for `aede analyze`; `--json` retains its default album placement.
