# WebAssembly analysis for FLAC

The GitHub Pages build publishes the analyzer at `analyze/` and `en/analyze/`.
The same analyzer also runs as a standalone page on localhost. Drop FLAC files
or a folder onto the dashed area, or click it to choose
**Open files** or **Open folder**. Both shortcuts are also available below
the area. Browsers without folder selection open the file picker directly.
A new selection replaces the results only if it contains FLAC files. Subfolders
are included. Other extensions are skipped. The browser only needs read access.

Drop a FlacCompagnon JSON report onto the same area or select it with **Open files**.
The saved measurements open in the report reader on the same page. Select the
matching audio to inspect its signal, or use **Clear all** to start a new analysis.

A single FLAC opens directly in the shared signal inspector. The three groups
of measurements appear above the signal as soon as the file is selected.
A progress bar identifies the current step. Placeholder bars leave room for
the values while the browser works. A dash in a finished report means the
measurement is unavailable.

Selecting several tracks or a folder (even one containing only one FLAC)
opens the desktop results table. The current file and progress appear beside
the track count. Rows appear in album order and fill in as the analysis progresses.
Shared columns follow the desktop app's default order, with **MD5** after
**Dynamics**. Technical statuses such as **OK**, **Clean** and **Upsampled**
keep their original names in both languages.
Search, filter or sort the list, or right-click a column header to choose columns.
Unreadable files show the error on their row. **Cancel** stops the queue and
keeps completed results. **Clear all** discards the batch and its session views.

Double-click a completed row, tap it on a touchscreen or activate its audio
icon with the keyboard. The inspector opens at the measurements and loads the
selected signal below them on demand.
Switch between **Spectrogram** and **Waveform**, play a selection or inspect a
finding. A timestamp in the optional **Signal** column opens the graph at
that event. Expand **Full analysis results** above the signal for the integrity checks
and underlying track data. Previous and next follow the filtered order and
skip unfinished or unreadable files. Press Escape or use **Back to table** to
return to the table with the current track selected.

The signal inspector uses the browser's audio decoder for the selected file
only. A browser without FLAC decoding can still display the Wasm measurements.
Preview limits are 384 MiB and 90 million samples across channels with a known
frame count. The inspector compares the name, size and CRC32 before associating
the signal with a completed report. Download saved PNGs to keep them.

The page analyzes one local FLAC at a time in 256 KiB chunks, retiring each worker before starting the next.
It uses the shared Rust decoder, track measurements, detection rules and JSON
serializer. The test supports native mono and stereo FLAC up to 24 bits at
8–192 kHz. At 32, 44.1 and 48 kHz, the AAC/MP3 search keeps up to 128 MiB
of decoded PCM at the file's original bit depth. Storage grows as the browser
decodes audio, in blocks of at most 1.5 MiB. At 44.1 kHz stereo this
covers about 12 min 41 s at 16 bits or 8 min 27 s at 24 bits. If the track
exceeds that budget or the FLAC header omits the sample count, the other
checks still run. The same applies if the browser cannot allocate more memory.
The report explains why AAC/MP3 has no result. Use the
desktop app for the full search on those tracks. The input file must be
smaller than 4 GiB.

Install the root npm dependencies with `npm ci`. Build from the repository root with the `wasm32-unknown-unknown` target and
`wasm-bindgen-cli` 0.2.132 installed.

```sh
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C target-feature=+simd128" \
  cargo build --locked --release --manifest-path prototype/wasm/Cargo.toml \
  --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir prototype/wasm/dist \
  --out-name flac prototype/wasm/target/wasm32-unknown-unknown/release/flaccompagnon_web_prototype.wasm
node prototype/wasm/check.mjs
node prototype/wasm/build.mjs
python3 -m http.server 4175 --bind 127.0.0.1 --directory prototype/wasm/dist/page
```

Open [the analyzer](http://127.0.0.1:4175/prototype/wasm/bench.html) in a browser
with WebAssembly SIMD and module worker support. Set the authenticity option before choosing files.
Rebuild the page after changing the worker, the Wasm module or the UI.
To build the complete site with the analyzer after generating the Wasm module,
run `FLACCOMPAGNON_SITE_ANALYZER=1 npm run build:site`. The two localized
analyzer pages are then available in `dist-site`.
Analysis time covers file reads through JSON serialization after module
initialization. Wasm memory is the linear memory size before worker shutdown.
Browser process memory also includes JavaScript, file blocks, the selected audio buffer and the signal worker.

The Node check exercises the compiled module, including malformed inputs,
MD5 mismatches and the memory limit. With the root npm dependencies installed,
run `node --test tests/wasm-bench.test.mjs` to check folder traversal, worker startup, selection and cancellation.

## Compare with native analysis

For comparison, give the CLI a fresh JSON destination. The separate `track`
binary times the native track API without the CLI's extra album measurement.
Replace `full` with `stream` for the unchecked mode.

```sh
cargo run --locked --release -p flaccompagnon-cli -- --force --json reference.json track.flac
cargo run --locked --release --manifest-path prototype/wasm/Cargo.toml \
  --features native-benchmark --bin track -- track.flac full
```

Compare `report.files[0]` with the expanded track report, excluding the local
path, filesystem timestamps and album measurement. Use a fresh worker per run.
Compare the detection flags, codec scores and fingerprints directly. Small
floating-point differences can occur in spectral measurements. On five test
FLACs, the largest observed difference was 0.0021 dB in `band_edge.drop_db`.
All other compared fields matched, including the AAC and MP3 results.
