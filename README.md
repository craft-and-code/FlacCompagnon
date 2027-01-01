<p align="center">
  <img src="press/logos/flaccompagnon-icon.svg" alt="FlacCompagnon logo" width="128" height="128">
</p>

# FlacCompagnon

[![CI](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/ci.yml/badge.svg)](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/ci.yml) [![Release](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/release.yml/badge.svg)](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/release.yml) [![Deploy to GitHub Pages](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/site.yml/badge.svg)](https://github.com/craft-and-code/FlacCompagnon/actions/workflows/site.yml)

[![Site: GitHub Pages](https://img.shields.io/badge/site-GitHub%20Pages-4b82f0?logo=github&logoColor=white)](https://craft-and-code.github.io/FlacCompagnon/) [![Docs: rustdoc](https://img.shields.io/badge/docs-rustdoc-7b4ff0?logo=rust&logoColor=white)](https://craft-and-code.github.io/FlacCompagnon/doc/) [![Latest release](https://craft-and-code.github.io/FlacCompagnon/assets/release-badge.svg)](https://github.com/craft-and-code/FlacCompagnon/releases/latest) [![App: MIT](https://img.shields.io/badge/app-MIT-lightgrey)](LICENSE) [![Analysis core: MPL-2.0](https://img.shields.io/badge/analysis%20core-MPL--2.0-orange)](core/LICENSE)

**An open-source desktop app for checking lossless audio, inspecting tracks, and managing music files.**

FlacCompagnon brings together everyday tasks you might otherwise use several apps for. Open a single track or a whole folder.

- **Check lossless authenticity.** Look for upscaling, upsampling, or lossy transcoding, as you would with [Lossless Audio Checker (LAC)](https://aes.org/publications/elibrary-page/?id=17972).
- **Inspect the audio signal.** Explore the waveform and check clipping, crest factor, and loudness. Measure peak and RMS as you would with [Audio Inspector](#project-inspirations).
- **View and export spectrograms.** Preview a single file for a quick visual check, as with [Spek](https://github.com/alexkay/spek), or export PNGs for a whole album.
- **Edit tags and cover art.** Update individual tracks or whole selections, with optional MusicBrainz and Discogs lookup. Use **Open without analysis** to go straight to editing.

FlacCompagnon also verifies embedded FLAC checksums, converts audio files, and exports M3U playlists in table order. The [analysis guide](docs/README.md) explains the results, thresholds, and limits.

Built with **Rust** and **Tauri v2**, it compiles to a small native app for **Linux, Windows, and macOS**.

[Press assets and approved logo](press/README.md).

> [!NOTE]
> **Transcoding detection.** Thanks to Olivier Derrien for sharing his [MATLAB reference implementation](https://github.com/craft-and-code/lac-transcoded). FlacCompagnon independently implements his published method in Rust. The [validation study](docs/transcoding.md#validation-study) compares the original and current detectors with LAC and the research scripts.

> **About this project.** FlacCompagnon was built with an AI assistant, as an experiment: how far can AI-assisted development go on a real, non-trivial piece of software — signal processing, a native desktop app, tests, CI, documentation? It also serves as a working case study on how to use AI effectively: every detection algorithm was validated against independently computed ground truth (reference encoders, real files, bit-exact replicas) before being trusted, and the limitations that remain are documented rather than hidden. The transcoding detection implements the re-quantization method published by Olivier Derrien (JAES 67(3), 2019), who also shared his reference MATLAB implementation for this port; related detection methods are described by Julien Lacroix, Yann Prime, Alexandre Remy and Olivier Derrien (AES 139th Convention, Paper 9416, 2015).

---

## What it does

### 1. Authenticity detections

Use the analysis block on the start screen or **Add titles…** to select audio. On macOS, the native picker accepts files and folders together. On Windows and Linux, the picker opens files and **File → Analyze Folders…** opens folders. You can also drag files or folders onto the window.

FlacCompagnon runs three **independent** authenticity detections. A track can trigger several findings. **Clean** means the available authenticity checks reported no findings. **Digital silence** identifies tracks where every sample on every channel is zero. On these tracks the analyzer skips the AAC/MP3 signature search and leaves its score empty. Click a badge in the **Detections** column or the results summary to show only matching tracks. Click it again when it is the only filter to clear it. Hover a row badge for the detection details. Open the funnel to the right of the three selection buttons and use **To review** to find tracks with reported findings or **Checks without results** to see where a check gave no result. Use **Missing files** for tracks the app could not locate. The funnel also lists the individual badges, including **Clean**, **Lossy**, **Bandwidth hint** and **Error**. The table shows tracks that match any selected filter. The funnel counts active filters and **Clear filters** resets them. See the details in **Full analysis** or enable the **Checks** column from the header menu. The **MD5** column shows **✓ OK** when the FLAC checksum matches.

| Detection       | Meaning                                                                                                                                                                                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Upscaling**   | Unused integer precision, or a persistent lower-depth quantization grid beneath low-level export noise. Grid-based depths are marked as estimates.                                                                                                                                                                                                                    |
| **Upsampling**  | Possible resampling: a high-rate container with limited bandwidth, which is an indicator rather than proof of origin.                                                                                                                                                                                                                                                 |
| **Transcoding** | Lossy source re-wrapped as lossless. Detected from the codec's own **quantization lattice**: rounding is irreversible, so a decoded lossy signal still sits exactly where its encoder put it, and re-wrapping it as FLAC preserves that. The statistical search can produce false positives, including on tonal signals. Missing checks are explained in the tooltip. |

See [Detection algorithms](#detection-algorithms) below for how each works, and its limitations. **Upscaling** measures zero low bits exactly and can estimate a lower-depth grid hidden by small residuals. **Transcoding** is statistical evidence requiring validation, while **Upsampling** remains a spectral heuristic. None of these checks certifies a recording's history.

A **search field** above the table filters which rows are shown — type a format, a bit depth, a detection name, anything a column displays. It only ever affects the display: playback order, the current selection, drag-reordering, and every export (CSV, JSON, M3U) all keep working off the full list, filtered or not.

**Right-click the header** to show or hide columns. To reorder the ones you've kept, press and hold a header cell and drag it left or right — the same gesture as dragging a row to reorder the list, just held a moment first so it doesn't collide with an ordinary click-to-sort. This includes **Quality** and **MD5**: both only ever appear when the data actually warrants them (a badge exists; a FLAC file is present), but where they show up in that order, like every other column, is yours to move. Columns added after your first run (see below) start hidden; anything you already had showing stays showing. The choice is remembered between launches. Alongside the always-computed columns, two more are available but hidden by default: **Codec** (the codec inside a multi-codec container — an M4A can hold ALAC or AAC, an OGG can hold Vorbis or Opus — blank when the container is already single-codec, like FLAC) and **Modified** (the file's filesystem modification date). Seven tag fields can also be added as columns — **Artist, Album, Title, Track, Year, Genre** and **Encoder** (the tool that produced the file, when it left one behind, e.g. a FLAC's Vorbis vendor string or an MP3's ID3v2 `TSSE` frame) — read from the same tags already fetched for the tag panel, so turning one on doesn't trigger a new disk read. Reordering only changes what's on screen: the CSV export keeps its own fixed column order regardless (see below), so a script or spreadsheet reading it by position isn't affected by how you've arranged the table.

**Drag rows out of the window** to hand the files to another app. Inside the table, dragging a row by its handle reorders the list; keep going past the window's edge and the row's file (or the whole selection) becomes an ordinary file drag that Finder, a tag editor or any app accepting files can take. Files are always copied, never moved, and files missing from disk are left out. A column sort still allows file copying outside the window. The native drag comes from CrabNebula's [tauri-plugin-drag](https://github.com/crabnebula-dev/drag-rs).

The **File** column supports Mp3tag/Finder-style inline renaming: select a single row, then hover over its filename to see the text cursor. Click the name to edit it, leaving a short pause after the selection click. Only the file's stem is editable — the extension is fixed and shown next to it as plain text, so a rename can never accidentally turn a `.flac` into a `.mp3` without actually transcoding it. **Enter** renames the file on disk; **Escape**, or clicking anywhere else, discards the edit and leaves the file untouched.

Renaming never replaces an existing destination, including when two requests choose the same name at the same time.

**APE and lossless WavPack with integer PCM** use the same effective depth, upscaling, upsampling and MP3/AAC source checks as FLAC, with the same sample-rate limits. Floating-point profiles, hybrid WavPack base streams and Musepack support signal measurements and spectrograms. [Supported profiles and limits](docs/shared-audio.md#imported-additional-formats-and-applicable-analyses)

SACD `.iso` input represents the complete preferred programme, stereo where available. Native DST and SACD reuse the same shared decoder for analysis and PNG generation; source files remain unchanged. Checked per-track waveform and spectral APIs are also available to library consumers. Speex remains withdrawn from the selected shared reader.

### 2. File fingerprints (MD5 + CRC32)

Every analyzed file also gets the **MD5 and CRC32 of its bytes** — tags and cover art included — computed in one read alongside its size and modification time. Two hidden-by-default columns, **File MD5** and **File CRC32**, show them; both are in the CSV and JSON reports, and both are searchable, so pasting a CRC32 out of an `.sfv` finds its file.

These answer a different question from the **MD5** column described next. This one identifies the _file as an object_ (checksum comparison, duplicate hunting, verifying a download); that one verifies the _audio_ against the signature FLAC stores in its own header, and is unaffected by retagging. A file can have an intact FLAC signature and still fail a `.sfv` check, and that is not a contradiction.

### 3. FLAC MD5 verification

Every FLAC file stores an MD5 hash of its decoded audio in the STREAMINFO block. FlacCompagnon reads it natively (no external `flac` binary required) and, by fully decoding the file, recomputes the hash to confirm the audio is intact — the same integrity check as `flac -t`.

The preview and inspector show a green shield before the track badges when the FLAC MD5 matches. A red shield indicates a mismatch or a verification error. Hover over it for the result. A missing or unverified signature shows no shield. The **MD5** column only appears when the analysis actually includes FLAC files, and reports one of:

- **OK** — signature present and the audio matches it.
- **Mismatch** — signature present but the audio does **not** match (corruption or a non-conforming encoder).
- **No signature** — the file was encoded without an MD5 (nothing to verify against).

**Tools → Add Missing MD5 Signatures…** re-encodes unsigned native FLAC files losslessly using Aède’s shared FLAC encoder. Each output keeps the original PCM and tags, is verified before it replaces the source, and is analyzed again. Damaged files and files that already carry a signature are skipped. See [FLAC MD5](docs/flac-md5.md#adding-a-missing-signature).

### Settings

**Tools → Settings…** (⌘, / Ctrl+,) gathers the app's choices in one window: the **checks the next analysis runs** (all by default; for example only authenticity and integrity, to scan a large library faster), the spectrogram PNG size and colours, the inspector's quality and loading and the update check at startup. Changes apply at once and are remembered. Enable the **Checks** column from the table header to see checks without results. To complete an analysis, enable the extra checks and add the same files again. The app preserves the previous selection of checks for unchanged files and refreshes the existing rows.

On macOS, the bar inside the Dock icon follows the progress shown in the analysis window once it advances. **Settings → General** controls background scan alerts, including a badge with the number of newly imported files.

### 4. Spectrogram generation

In **Full analysis → Advanced**, use **Lines** to show or hide the 16, 20 and 22 kHz reference lines on the live spectrogram.

In the spectrogram’s **Settings**, choose an **FFT size** of **256** or **512** to inspect short transients. Larger windows separate nearby frequencies more clearly.

Use **Saved images** in **Advanced** to view the track’s saved spectra and waveforms, including annotated versions. **Save view** exports the spectrogram and waveform of the same passage in a single PNG. The image appears in the gallery once the save completes. The compact preview uses the PNG filename assigned by the batch export, including any number added for a duplicate base name. It prefers the exact filename in `spectrograms/` or `spectres/` when its PNG header is valid. Use **Compute spectrogram** in the top-right corner of the saved image to calculate the live preview from the audio.

Open **Full analysis results** to expand the report. Use the **Inspect** panel beside the graph to jump to a finding. The readout to the right of the playback slider shows the end of the visible interval, followed by **Loop**. Use **Clear selection** beside **Area** to discard an unsaved area or undo a zoom made by dragging on the graph.

While the spectrogram opens, its panel shows the current step, including the sample count before drawing starts. Progress and time estimates appear when a total is known. The step list and speeds appear below the bar.

Phémios uses the same analysis summary for imported JSON reports and results saved by Aède. Skipped checks remain distinct from checks that returned no findings.

The inspector groups its summary by source and spectrum, levels and dynamics, and stereo and signal. In **Full analysis results → Source & integrity**, copy the complete **File MD5** and **File CRC32** using the buttons beside their values.

Above the measurements, the inspector groups file quality, clipping and dynamic range into three cards. They show the declared resolution and source evidence, explain the available headroom and describe the track’s dynamics in plain language. The exact peak, DR and crest factor values remain in the report.

**Stereo & signal** also shows the channel mode and left/right balance. Use **Measure album** under **Additional measurements** to calculate album loudness for the open track's album.

The **Waveform** readout shows the sample peak, RMS level and crest factor for the visible interval. All three follow zoom and pan.

Drag the centre of the **Overview** frame to move along the track. Drag either edge to adjust the visible interval while keeping the opposite edge fixed.

Choose **Spectrograms → Generate Spectrograms** to render a lossless PNG per track in table order entirely in Rust. **Spectrograms → Size** offers a **1200 × 627** standard plot (default) or **1800 × 940**; margins hold the time/frequency axes, level color bar, title/artist, audio properties and FlacCompagnon signature. **Spectrograms → Color** sets the palette for previews, the inspector and PNG exports. **Blue** is the default. The app remembers your choice across restarts. Images are written atomically in `spectrograms/` beside the audio after checking that the source still matches. The reusable `flaccompagnon-spectrogram` crate owns computation and rendering; there is no Python, system-font or FFmpeg renderer. Admitted DSF/DFF, DST and SACD ISO programmes use the shared native wideband decoder. Optional FFmpeg remains only for existing out-of-profile uncompressed DSD. See the [spectrogram guide](docs/spectrograms.md) and [reusable crate API](spectrogram/README.md).

The table preview and advanced inspector draw the spectrogram from left to right during decoding. Normal keeps a 4096-point FFT with 50% overlap. Fast uses 2048 points without overlap for the whole track. The inspector and PDF export verify an available analysis checksum before drawing. The inspector rechecks the audio file before reusing a cached spectrogram, playing audio from the view, or saving it. The one-file viewer also checks the file before showing a cached channel. When you start playback in the inspector, the results footer and media keys keep checking that same file when they resume or seek. When generating PNGs or a PDF report, the preview follows the current file. The table can reuse saved PNGs, and the inspector can reuse a whole-track spectrogram already computed in the current session.

To look at one file without analyzing it, drop an audio file on **Preview one file**, click the block to choose a file, or use **Spectrograms → Open File Spectrogram…**. This opens that file's Fast spectrogram alone, like a standalone spectrum viewer: no checks, no verdict, and the file is not added to the list.

Choose **Open without analysis** on the start screen to work on tags or conversion. Drop files or folders on the block, or click it to open the native picker. On macOS, the picker accepts files and folders together. On Windows and Linux, use **File → Open Folder Without Analysis…** to pick a folder. The table shows the standard tags in the same order as the tag panel, followed by any extended tags found and the full file paths. Click a header to sort, and right-click it to show or hide columns. Clicking outside an edited cell or pressing **Enter** prepares the tag change. **Escape** cancels the current edit. Changed cells show an undo button, and **Save tags** writes the pending edits to disk. Selecting tracks opens the left tag panel. Use **Edit selected tags…** to reopen a panel you have hidden. **Apply** prepares only the fields you edited there. Select one file and choose **Spectrogram…** to open its preview. **Search online…** stages MusicBrainz or Discogs results for the selected tracks. To convert or compress the tracks, choose **Convert files…**, then **Add N selected**.

### 5. Audio quality, channel and restoration checks

- **Spectral cutoff** — measures the highest frequency with appreciable averaged spectral content, plus the sharpness of the transition and the level above it. The [cutoff measurement](docs/spectral-cutoff.md) combines channel powers so that opposite polarity cannot erase content. When no complete 8192-sample window contains spectral energy, the analyzer tapers the available audio before zero-padding. This keeps short sounds after a silent intro measurable.
- **Spectral rolloff (85%)** — the frequency that contains 85% of measured spectral power at or below it. The Advanced inspector shows it alongside the cutoff and global stereo correlation and labels the detected container as **Container**. See [the rolloff calculation](docs/spectral-cutoff.md#spectral-rolloff-85).
- **Decoded PCM and stereo** — Advanced shows the exact decoded sample count per channel, signed PCM min/max and broadband Side/Mid in dB with a width guide. Full analysis results also shows the raw PCM peak and the Mid and Side energies. CSV and JSON retain these measurements. The spectral rolloff is also in PDF. [PCM range](docs/clipping.md#pcm-sample-range) · [Global Side/Mid](docs/stereo-balance.md#full-band-side-mid)
- **Noise floor estimate** — measures quiet passages in the decoded track and reports an estimate when their level is clearly below the median. CSV includes the estimate and JSON also includes window coverage and levels. [Noise-floor method and report fields](docs/noise-floor.md)
- **Channel relationship** — flags exact or near dual-mono as **Fake stereo**; reports whole-track L/R correlation and a likely polarity inversion at correlation ≤ −0.95; reports unweighted RMS balance (`L +x.x dB`, `R +x.x dB`, or a silent channel); and measures high-frequency Side/Mid width as **HF Stereo**. This experimental cue measures 6–20 kHz (limited by Nyquist) against 1.5–5 kHz. Persistent narrowing can result from intensity stereo, but does not identify a codec or prove a defect. These measurements are available for two-channel material and describe the signal; they do not determine artistic intent.
- **Local and frequency-band phase** — reports minimum short-window L/R correlation in **Local phase** and across four frequency bands in **Band phase**. Hover for aggregate correlations, minimum locations, eligible coverage and opposed-window shares. These measurements reveal opposition hidden by a positive whole-track average. See [local phase](docs/local-phase.md) for the method and reproducible test audio.
- **Clipping** — counts each run of at least three consecutive samples on one channel whose absolute amplitude reaches 0.9997 or more. Sample peak is capped at 0 dBFS. Raw PCM peak retains floating-point levels above full scale. It is independent of whether the file is lossless.
- **DC offset** — measures the whole-file mean independently on each decoded channel. **DC (%)** shows the largest absolute mean as a percentage of full scale, with signed channel values on hover. Silence measures zero; short excerpts and incomplete low-frequency cycles can have a nonzero mean. See [DC offset](docs/dc-offset.md) for interpretation and test fixtures.
- **True peak** — reports the inter-sample peak in dBTP through 4× oversampling with a 48-tap polyphase FIR. A file can have clean stored samples yet reconstruct above 0 dBTP.
- **Track RMS and Crest factor** — [whole-track levels](docs/dynamic-range.md) use all channels and include quiet passages and silence. Find them in **Full analysis results → Levels & dynamics**, two optional table columns, CSV, JSON and each PDF track page. Zoom and pan affect only the Waveform readout.
- **Dynamics (DR)** — estimates peak level against the RMS of the loudest 20% of sustained blocks. It describes crest factor in loud passages and is independent of losslessness.
- **Compare two tracks** — view their analysis measurements side by side and check whether their decoded audio matches. See [Compare two tracks](docs/user-guide.md#compare-two-tracks).
- **Integrated loudness and LRA** — reports EBU R128-style integrated loudness in LUFS and loudness range in LU for valid mono or stereo streams. Silence, very short files and unsupported layouts have no reading.
- **Momentary and short-term loudness** — **LUFS-M max** and **LUFS-S max**, immediately after LUFS, show the loudest complete 400 ms and 3-second windows. Hover for their locations. Both reuse K-weighted power without gating and check every decoded frame. See [momentary loudness](docs/momentary-loudness.md) and [short-term loudness](docs/short-term-loudness.md) for calculations and test audio.
- **Impulses and dropouts** — counts candidates for short click-like pulses and exact-zero gaps, with channel, timestamp and duration available on hover. Unavailable counts appear as dashes and sort last. Use the locations to audition the recording.
- **Bitrate and Est. bitrate** — optional columns placed side by side, hidden by default. Enable them from a table header's context menu. FlacCompagnon remembers their visibility across launches. In **Full analysis results → Source & integrity**, **Est. bitrate** appears directly below **Bitrate**. [Estimated bitrate](docs/spectral-cutoff.md#estimated-bitrate)
- **File size** — read straight from the filesystem by the Rust core, never derived from bitrate × duration, so it matches what your file manager reports for the same file. Displayed with **decimal** units (1 kB = 1000 bytes, as macOS Finder and most Linux file managers do); hovering the cell shows the exact byte count. Note that Windows Explorer labels _binary_ units "KB"/"MB", so it will show a slightly smaller number for the same file.

See the [analysis guide](docs/README.md) for one page per measurement, including formulas, thresholds, limitations, automated checks and manual fixtures.

### 6. Save & reload (on demand)

Analysis never writes anything by itself. When you want to keep the results, click **Save…** and pick a name and location — nothing is dropped into your music folders unless you ask for it. One dialog pick writes **two files, same stem, same folder**:

- a spreadsheet-friendly **`.csv`** — status, authenticity findings, lattice score, cutoff, bit depth, channel relationship, local and band phase evidence, HF Stereo, DC offset, clipping, true peak, LUFS, momentary/short-term maxima and their locations, LRA, dynamics, whole-track RMS and crest factor, balance, suspected impulses/dropouts and their retained locations, FLAC MD5, codec, bitrate, modification time, the two file fingerprints, and the estimated bitrate with what it rests on. The size is a raw byte count, so a spreadsheet can sum and sort it;
- a **`.json`** that round-trips the _entire_ analysis — every field, including the nested per-detection detail — so it can be reloaded later.

**Both files follow the table's row order**, including a manual drag-reorder. Beyond that the two behave differently on purpose:

|         | rows         | columns                                                                                                                                                                                         |
| ------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.csv`  | as displayed | **fixed column order** — hiding or reordering columns on screen does not change the file. Tag columns (Artist, Album, …) are not exported: they come from the tag panel, not from the analysis. |
| `.json` | as displayed | every analysis field, always. A hidden column's value is still in there.                                                                                                                        |

CSV keeps the same columns for partial and complete checks. A skipped check or a decode failure leaves the corresponding detection flags, clipping results and event counts empty. A completed AAC/MP3 search without a finding exports `transcoding=false`. When the search gives no result, both the flag and score stay empty. A DSD track checked only at the header exports `Not analyzed` with empty detection flags. Measured counts of zero stay `0`. On digital silence, the cutoff, rolloff and peak levels in decibels are empty. The measured raw PCM peak is `0`.

If a file fails to decode, the CSV shows `Error` in `status` and records the reason in the final `analysis_error` column. Unknown sample rates, channel counts and durations stay blank.

The JSON's completeness is not a formatting preference — it is what reloading depends on. A saved analysis that dropped whatever happened to be hidden at save time would lose data rather than merely look different.

To reload a saved analysis, **drop the `.json` file onto the window**, same gesture as dropping a folder — there's no separate button for it. The table renders instantly from the file, with no audio re-decoded. This also means the export reflects exactly what's on screen: rows removed with the trash icon before saving are **not** included in either file, and won't come back on reload.

#### A PDF to read, print or send

Select one or more tracks, then choose **Generate PDF…** from **File → Export** or the context menu to save one document. It opens with a summary of the selection: totals, the findings and a table of every track with its bandwidth, whose rows link to the track's page. Each track then gets one page: its name and warnings, four tables of measurements, and its spectrogram, waveform and loudness over time. A single track gets its page alone. The loudness curves leave gaps where a level could not be measured and show isolated measurements as points. Fields shown in red are the measurements behind a warning.

Tracks follow the table's order. The progress indicator switches to **Writing PDF report…** after the charts are drawn. **Cancel** remains available while the pages are prepared and encoded. The tables use the analysis already in the list; the charts are measured from the audio files, which are only read. If a file is missing, has changed since analysis or cannot be decoded, its page keeps the tables and says why the charts are missing. Everything happens on your computer. The bundled font covers Latin, Greek and Cyrillic; other scripts in a file name appear as empty boxes.

The PDF shows **Not checked** for **Bandwidth for bitrate** when there is no usable bandwidth measurement or the lossy bitrate comparison is unavailable.

When clipping could not be measured, the app and its PDF show a dash. The CLI reports that the clipping check is unavailable. The PDF displays a measured count of zero as `0`.

### 7. Tag editing

In the analysis results, selecting rows opens the **tag panel** on the left. **Save** writes those tag edits to the selected files.

- **The usual fields**, Mp3tag-style: title, artist, album, album artist, composer, year, genre, track and disc numbers (with totals), comment, and a compilation flag.
- **Batch editing**: select several tracks and every field shows either the shared value or a **“multiple values”** badge. Only the fields you actually touch are written — the others are left exactly as they are on each file, so editing the album of 12 tracks never flattens their differing titles.
- **Renumbering**: select two or more tracks and click the renumber icon to the right of the funnel to set Track to 1–N and Track Total to N across the selection, in the order shown in the table (not the order you clicked them in) — a confirmation dialog spells out exactly what will change before anything is written.
- **Cover art**, shown edge-to-edge at its own aspect ratio with a banner below carrying its dimensions/format/size and a **role picker** (_Front cover_, _Back cover_, _Artist_, …) — pick a different role to relabel the artwork without touching the image itself. When the selection holds several different covers, chevrons (and a 3 s auto-advance) cycle through them and the role picker is disabled (relabeling only makes sense when every selected file shares the exact same image). **Drop an image file onto the artwork** to replace the cover — as _Front cover_ — on every selected track. The extract button writes every distinct cover in the selected tracks’ common folder as a plain image file — `cover.<ext>` for the first, `cover-2.<ext>`, `cover-3.<ext>`, … for the rest, so a selection with several genuinely different covers gets all of them instead of one overwriting the last.
- **Extended tags**: everything else present in the file (ISRC, BPM, ReplayGain, label, …) opens in its own pop-in, merged across the selection with the same "multiple values" handling. Click a row twice to edit its value; a grouped +/− adds a tag from a curated list of common fields for the file's format (lofty, the tagging library, can only write a known tag key, not an arbitrary custom one) or removes the selected row. Nothing is written until you press the pop-in's own **OK**, which only stages the change into the panel — the outer **Save** is still the one thing that ever reaches disk.
- **Search online** looks the release up on **MusicBrainz** and, optionally, **Discogs**, and pre-fills the panel from the result — see below.

Nothing is written until you press **Save**; **Reset** discards every pending change and re-reads the files.

#### Online lookup (MusicBrainz + Discogs)

Together with **Check for Updates** (see [Network use & privacy](#network-use--privacy)), this is the only feature that uses the network, and it only ever runs when you click **Search online** — never automatically, never in the background.

It picks the most precise starting point available:

1. If the files already carry a **MusicBrainz Release ID** (e.g. they were tagged with Picard), it goes straight to that exact release — no guessing.
2. Otherwise it searches using the **artist/album already in the tags**.
3. With no usable tags at all, it _suggests_ a query guessed from the **file name** (`01 - Artist - Title.flac`), shown for you to confirm rather than searched blindly.

Results from both sources are listed with a source badge. Picking one shows its track list and cover; **Apply** stages the values into the tag panel’s fields — it does not write anything, so you can review or adjust before pressing **Save** as usual. With a single track selected you can also click a track in the list to fill in its title and number; with several selected, only album-level fields are offered (there is no reliable way to guess which file is which track).

**Discogs** requires your own free personal access token (discogs.com → Settings → Developers). Open **Discogs token** inside the search pop-in, paste the token and select **Save token**. It is stored in macOS Keychain, Windows Credential Manager or Linux Secret Service. Saved secrets stay in the backend; the panel shows only whether a token is present. **Forget token** removes the app's saved credential, but does not revoke the token at Discogs. Without an available token, only MusicBrainz is searched. **MusicBrainz needs no key.**

An older token in browser storage is migrated automatically at startup. If the system store is locked or unavailable, the app reports the failure and offers **Retry secure storage**; it never saves a new plaintext fallback. A failed migration keeps a recovery copy only for the current session, so retry before closing. A browser cleanup failure is reported separately and prevents **Forget token** from claiming completion.

### 8. Playlist export (M3U)

Click the export-playlist icon next to the renumber icon (or use the **Export** menu) to write the current list to an M3U playlist, **in the order shown on screen** — including any manual reordering you did by dragging rows, and excluding rows you deleted with the trash icon. Two formats are offered, Extended by default:

- **Extended M3U** (`.m3u8`) — adds an `#EXTINF` line per track carrying its duration and `Artist - Title` (from the tags, falling back to the file name), so players show proper names without opening every file.
- **Simple M3U** (`.m3u`) — the paths only; understood by essentially everything.

Paths are written **absolute**, so the playlist plays from anywhere on the machine, but it will break if you later move the audio files.

### 9. Playback

Click the play icon on any row to preview it — no tag panel or selection required. A footer bar shows what is playing (cover, title, artist, format) and carries the transport: **Previous / Play-Pause / Next**, a seek bar (click or drag anywhere on the track), and a volume control (click the speaker icon to mute, click again to restore full volume).

Dragging the playback slider in the footer or Advanced previews the destination. Release it to seek while preserving the player's play or pause state.

The output controls include the shared Aède equalizer: load the current profile, choose 1–32 parametric bands or graphic modes with 10/15/31 sliders, keep channels linked or edit left/right independently, then Apply the draft. Modes retain their settings. The response plot comes from the real Rust coefficients at the stated display clock; playback validates the actual clock again. Presets use Aède's common local-user library, shared with the CLI and Phémios.

The same editor previews local AutoEq parametric text with its global preamp and optional measurement attribution. Imported controls remain identifiable after edits and preset export/import. Points support frequency/gain dragging, keyboard arrows, Shift for finer steps and Alt+Up/Down for parametric Q; Escape cancels a drag. Preview leaves playback unchanged until Apply. A loaded convolution requires explicit consent before combining corrections.

Full analyses retain whole-album loudness evidence in JSON reports and place the measured value in the `album_integrated_lufs` CSV column. The cell stays empty when no measurement is available. Album-normalized preview first reuses an exact current report match, then uses the shared Aède meter if evidence is missing or stale. Select all album tracks before Play: the frozen queue defines the programme, and one common gain preserves relative track levels.

Pressing the footer's Play button decides what to play next from the selection **at that moment**:

- **No selection** — starts at the top of the table and plays straight through to the end.
- **One row selected** — starts at that row and plays on to the end, same as no selection but for the starting point.
- **Several rows selected** — plays just that selection, in table order (skipping any unselected row in between), and stops once the last one finishes.

Previous/Next and the natural advance once a track finishes both follow whichever of those applies. That choice is made once, when Play starts — **changing the selection while something is already playing has no effect on the playback in progress**, only on the next time Play is pressed. Clicking the play icon on an individual row previews it directly (no tag panel or selection required) and follows the same rule for what it plays next.

### 10. Conversion

A second panel, mirroring the tag panel on the right, converts audio files to another format — entirely separate from the results table: what you drop into its own drop zone is analyzed for nothing, just converted. Open it from the toolbar's convert icon; the same **×** closes it as everywhere else.

- **Formats**: **FLAC** (lossless, the default), **Opus** (lossy, recommended — free and efficient), **MP3** (lossy, for players/hardware that don't speak Opus), and **WAV** (uncompressed 16-bit PCM — a guaranteed-honest copy, useful for a file this app has flagged as fake-lossless). All four are royalty-free: FLAC and WAV need no codec license at all, Opus was designed royalty-free from the start, and MP3's patents have all expired. Opus and MP3 offer a bitrate picker; "Auto" uses a sensible default (160 kbps for Opus, 256 for MP3).
- **One click converts everything imported.** Click a row in the imported list to toggle it; with at least one row toggled, the button switches to converting just that selection instead.
- Converting asks for a **destination folder**, then **mirrors the source folder structure** underneath it — sub-folders and all — with each file's extension swapped for the new format's.
- **Tags and cover art follow the file** into whichever format you convert to — title, artist, album, track and disc numbers, year, genre, comment, compilation flag, embedded artwork, and any extended tags. A file that converts but whose tags couldn't be carried over is reported separately from a failure, since the audio is there and playable.
- **FLAC gets a compression setting** — _Fast_, _Balanced_ (the default) or _Maximum_ — which trades encoding time against file size. It never touches the audio: all three decode back to the exact original, bit for bit. These are deliberately not libFLAC's `-0`…`-8`: the encoder here is the pure-Rust `flacenc`, so borrowing those numbers would imply an equivalence the output doesn't have.
- **"Also copy other files"** copies everything else that shares a source folder — covers, `.m3u` playlists, generated spectrograms, anything — to the same destination, unconverted. It's all-or-nothing: there's no per-file picker.
- **"Keep original file dates"** stamps each converted file with its source's last-modified date, so the copies sort by date the way the originals did. Applies to every format, not just FLAC — it's a property of the file written, not of the codec.
- The drop zone animates while a batch runs, and the **whole app is frozen** for the duration (only the panel's own Cancel button stays live) — nothing else needs CPU cycles while your machine is busy encoding, and if a track was playing it's paused automatically first.

Converting never touches your original files. It stages each output beside its destination and publishes it only after encoding and metadata copying finish. Existing destination files are never replaced; duplicate output names or paths escaping the chosen output folder are rejected. Choose an empty folder for a new run. Files copied by **Also copy other files** also preserve existing outputs and skip the output subtree when it is inside the source folder. **DSD sources (`.dsf`, `.dff` and SACD `.iso`) are currently available for analysis and playback.** Conversion reports a per-file error for these inputs. Opus and MP3 only accept a handful of fixed sample rates, so a hi-res source (88.2/96/176.4/192 kHz) is resampled first with Aède's bandlimited rate converter, filtered before decimation so ultrasound cannot fold into the audible band.

---

## Supported formats

| Family                 | Input formats and extensions                                                                                                                              | Decoder                                                                                                                                  | What the analysis covers                                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lossless PCM           | FLAC (`.flac`), Ogg FLAC (`.ogg`, `.oga`), WAVE (`.wav`, `.wave`), AIFF/AIFC (`.aif`, `.aiff`, `.aifc`), CAF (`.caf`), and ALAC (`.alac`, `.m4a`, `.mp4`) | Native                                                                                                                                   | Signal measurements and applicable authenticity checks, including effective bit depth for supported integer PCM and the audio MD5 check for FLAC streams         |
| WavPack, Musepack, APE | `.wv`, `.mpc`/`.mp+`/`.mpp`, `.ape`                                                                                                                       | Native via the shared Aède reader                                                                                                        | Playback, spectrograms and applicable PCM signal measurements for [qualified profiles](docs/shared-audio.md#imported-additional-formats-and-applicable-analyses) |
| Lossy                  | MP3 (`.mp3`), AAC in ADTS (`.aac`) or MP4 (`.m4a`, `.mp4`), Vorbis and Opus (`.ogg`, `.oga`; also `.opus` for Opus)                                       | Native, including bundled libopus for Opus                                                                                               | Codec label, applicable signal measurements and a **Bandwidth hint** for eligible MP3/AAC files                                                                  |
| DSD and SACD           | DSF (`.dsf`), DSDIFF (`.dff`, including DST), SACD images (`.iso`)                                                                                        | Native for qualified DSD64–512, DST64–256 and SACD programmes. Optional FFmpeg fallback for other uncompressed DSD clock/layout profiles | Container validation and the PCM-source check                                                                                                                    |

FlacCompagnon identifies the container from the file's bytes. A WAV renamed to `.flac` is flagged. Codec and layout restrictions still apply, such as the timing profile for AAC in MP4 and the requirements for known-length Opus with identified speaker mappings.

The table covers formats imported by FlacCompagnon. The shared Aède reader also supports [qualified Matroska/WebM profiles](https://github.com/craft-and-code/aede/blob/a9d14fd756d2d7b1a0bbc8ae7f8cbb610528d889/docs/design/native-audio-qualification.md), which are outside FlacCompagnon's import list.

See [Conversion](#10-conversion) for PCM input restrictions and supported outputs (FLAC, Opus, MP3 and WAV).

---

## How it works

```mermaid
flowchart LR
    subgraph UI["TypeScript UI"]
        drop["Drop a folder<br/>or audio files"]
        table["Results table<br/>+ progress"]
    end

    subgraph core["flaccompagnon-core (Rust)"]
        list["List supported<br/>files"]
        decode["Decode<br/>(symphonia)"]
        fused["FLAC: fused pass<br/>analysis + MD5 (claxon)"]

        subgraph analyzer["Streaming analyzer — one pass over the samples"]
            fft["FFT spectrum<br/>▸ cut-off"]
            mdct["MDCT long + short<br/>▸ AAC re-quantization grid"]
            bits["Effective bit depth"]
            levels["Clipping · true peak · DR · DC offset<br/>stereo · local/band phase · HF width<br/>LUFS · M/S maxima · LRA · discontinuities"]
        end

        verdict{{"Upscaling · Upsampling · Transcoding"}}
    end

    save["Save…<br/>CSV + JSON"]
    pdf["Generate PDF<br/>▸ summary + one page per track"]
    spectro["Spectrograms<br/>▸ native Rust PNG ▸ spectrograms/"]
    m3u["Export playlist…<br/>M3U / Extended M3U"]

    subgraph tagging["Tag panel — the only writer"]
        tags["Read/write tags + cover<br/>(lofty)"]
        online["Search online<br/>▸ MusicBrainz · Discogs"]
    end

    drop --> list --> decode --> analyzer
    decode -.->|FLAC only| fused
    fft & mdct & bits --> verdict
    verdict --> table
    levels --> table
    fused -.->|MD5 verdict| table
    table -->|on demand| save
    table -->|on demand| spectro
    table -->|on demand| m3u
    save -.->|drop the .json back| table
    table <-->|on selection| tags
    online -.->|staged into the fields,<br/>you still press Save| tags
```

<sub>Analysis only ever reads your audio. The CSV/JSON report, the spectrogram PNGs and the M3U playlist are written only when you ask, and never inside your audio files. Tag editing and <b>Tools → Add Missing MD5 Signatures…</b> write to a track on an explicit save or confirmation. Tag edits preserve the audio stream. <b>Search online</b> and <b>Check for Updates</b> are the only features that touch the network, and only on an explicit click (or at startup, if you tick that box).</sub>

The Cargo workspace contains five crates.

- **`core/`** — the reusable Rust analysis engine and the CSV/JSON report format, with no Tauri dependency.
- **`spectrogram/`** — reusable streaming STFT and lossless PNG rendering (MPL-2.0), shared with Aède.
- **`services/`** — shared spectrogram export, plus tag editing, conversion, playlists, PDF reports and file relocation for the desktop app.
- **`cli/`** — the standalone `flaccompagnon` command for audio analysis, PNG spectrograms and JSON reports.
- **`src-tauri/`** — the Tauri desktop app that wraps the engine and services.

### Command line and Aède

The command accepts files, folders or a mix of both. Use `--show-results` to print the file path with each set of measurements. A FLAC MD5 mismatch identifies the affected file on stderr and returns exit code 1 even when decoding succeeds. The `--json` option writes the same complete, re-importable report as the desktop app.

```bash
cargo run --release -p flaccompagnon-cli -- ~/Music/Album --json ~/Music/Album/FlacCompagnon.json
cargo run --release -p flaccompagnon-cli -- track.flac --analysis loudness --analysis phase
cargo run --release -p flaccompagnon-cli -- track.flac --png track.png --json track.json
cargo run --release -p flaccompagnon-cli -- ~/Music/Album --spectrograms --json-layout album
```

Use `--png PATH.png` for one audio file or `--spectrograms` for one image per track in the same `spectrograms/` folders as the app. Image export alone skips analysis. Add `--json`, `--json-layout`, `--show-results` or `--analysis` to run checks as well. Existing PNGs require `--force`. See the [CLI guide](docs/cli.md).

If an explicitly named path is missing, inaccessible or an unsupported file, the CLI prints its path on stderr and exits with status 1 after processing the available inputs. A JSON report may still be written from the available files.

The installed executable is named `flaccompagnon`. `--analysis` runs only the selected measurements and their necessary dependencies when no JSON output is requested. Combine names with commas or repeat the option. A scan without `--analysis` runs every check unless only images are requested. JSON exports always contain every measurement; combining `--analysis` with `--json` or `--json-layout` is rejected before scanning. Use `--show-results` to display the complete analysis while exporting JSON. The standalone `-a flac-md5` check uses the shared Rust verifier for native and Ogg FLAC. Use `flaccompagnon --help` for the available names and scan options.

[Aède](https://craft-and-code.github.io/aede/) uses this Rust engine directly through `flaccompagnon-core`. Its `aede analyze` command can save one FlacCompagnon report per album in album or artist folders, according to the chosen `--json-layout` option. Aède stores the measurements with their FlacCompagnon source attribution; it can also import an existing report with `aede import`.

---

## Detection algorithms

These use published detection principles described by Julien Lacroix and Yann Prime in their AES papers (see [references](#references)). FlacCompagnon is an independent re-implementation of the _principles_ — the transcoding implementation was compared with the author-provided MATLAB reference and papers; its thresholds remain tunable in `core/`.

**Upscaling (integer precision).** Every decoded integer sample from every channel is checked through the end of the file. Always-zero low bits identify exact padding. A second, conservative check recognizes a lower-depth quantization grid beneath small residuals, including the supplied Audacity 16-to-24-bit export. It requires varied audio in several windows per channel. For 16-bit material exported as 24-bit PCM, an additional check can recognize shaped dither such as F-weighted or Shibata. It tests the residual for local changes and persistent tones before accepting a wider spread. **Real bits** shows exact depth or a marked estimate such as **≈16-bit**. JSON and CSV retain exact occupied bits and the measurement method. For **Digital silence**, the declared depth stays visible, **Real bits** shows a dash and the track receives neither an **Upscaled** flag nor a **Hi-Res** badge. A negative finding does not prove native resolution: noise or processing can erase the grid. See [method, sources, tests and limits](docs/upscaling.md).

In the [bit-depth validation study](docs/upscaling.md#validation-study), FlacCompagnon flagged 105 of 105 known full-track 16-to-24-bit conversions, up from 46. Lossless Audio Checker 2.0.5 returned an overall _Upscaled_ verdict on 16. Both tools raised zero depth alerts on 59 originals using all 24 bits. The study also shows where very quiet edits can be mistaken for export noise.

**Upsampling (bandwidth heuristic).** Above 48 kHz, the detector [averages FFT power separately for each channel](docs/upsampling.md) over up to 240 positions across the track. It looks for a sharp drop followed by a quiet upper band and checks that the drop persists over time. If a prominent harmonic or a very low noise floor obscures the result on one channel, the detector compares the shape of the drop across channels. A borderline residual also requires a flat, steady noise floor at the same absolute level across channels. For a possible doubling of the sample rate, it can distinguish a weak mirrored copy of the bass from independent ultrasonic noise by tracking phase. Local MDCT measurements can also identify conversions affected by clipping. Every active channel needs at least three supporting windows and 70% agreement. A native recording with a steep low-pass filter can still trigger “Possible upsampling”, and ultrasonic noise can obscure a real conversion. The [validation study](docs/upsampling.md#validation-study) compares the detector with Lossless Audio Checker 2.0.5 on 84 recordings, 420 known conversions and synthetic controls.

**Transcoding (lossy source).** FlacCompagnon implements Olivier Derrien’s published requantization method in Rust and checks its behavior against the author’s MATLAB reference. See the [references](#references).

The idea in one sentence: a lossy encoder quantizes its transform coefficients onto a lattice, and decoding to PCM does not move them off it. So the detector reproduces the codec's analysis chain, scales each scalefactor band by a candidate scalefactor, rounds, and measures how far the coefficients had to move. The statistical model assumes uniform rounding error on genuine lossless audio (an assumption that can fail on tonal or near-silent signals); on a transcode it collapses toward zero, because the values were already on the grid.

Two codecs are searched, and both must be, because they look in different transforms — a file the AAC sweep calls clean can still be an MP3 transcode:

- **AAC** — MDCT straight onto the PCM, 2048-sample long windows and 256-sample short ones, four window shapes, all **1024** sample alignments. Only the encoder's exact alignment makes the coefficients snap back onto the lattice; one sample off and the effect is gone.
- **MP3** — the hybrid filterbank: a 512-tap polyphase bank into 32 subbands, an 18-point MDCT per subband, then the alias-reduction butterflies. **576** alignments, one granule.

The stereo search compares independent groups of passages. MP3 prefers energetic windows without full-scale samples. When AAC is already flagged, a late MP3 match needs agreement between later peaks and all twelve left, right and Mid measurements at the same position. AAC can retry at **one eighth amplitude** on an analysis copy. It checks a detected position after three small shifts and on two extra groups.

For single-channel MP3 candidates, the detector reuses the alignment scores to check whether the peak stands out from the rest of the sweep. This reduces weak MP3 signatures on some tonal recordings. [MP3 alignment contrast](docs/transcoding.md#alignment-contrast-for-single-channel-mp3)

Hover over **Transcoded** for the signatures and the AAC stability indicator. **Uncertain** keeps the finding visible. **Unverified** means the extra check lacked independent material or the input was mono. Both signatures can appear together. The badge alone cannot establish the original codec. See [Transcoding detection](docs/transcoding.md).

Each codec keeps its own parameters (scalefactor bias, δ range, significance threshold) as the standards and the author's tuning define them; they are not interchangeable. The score is the fraction of (band, scalefactor) trials whose rounding error fell below its statistical threshold, pooled across selected frames after choosing each frame's best window shape, then maximised over alignments and tested channel modes (L/R/M/S). It runs at 32/44.1/48 kHz, the rates the scalefactor band tables cover.

> [!WARNING]
> **Calibration is preliminary.** AAC uses 64 frames × 64 scalefactors and λ = 0.0125; MP3 uses 8 × 8 and the provisional λ = 0.031. Each group uses the same frames across channel modes. A high score can fail the agreement or contrast checks. A detector that lacks its full frame count abstains rather than reusing its threshold on fewer observations. Trials that round every coefficient to zero can guide alignment but do not vote for a positive score. A pure lossless 24-bit sine can still cross the AAC threshold. The score is not proof of provenance.

The [751-WAV comparison](docs/transcoding.md#validation-study) found the following results. Codec identification credits the known last codec even when both signatures appear.

| Detector                       | Known conversions flagged | Correct codec included | Witnesses flagged |
| ------------------------------ | ------------------------: | ---------------------: | ----------------: |
| FlacCompagnon, initial         |          536/572 (93.71%) |                493/572 |            41/179 |
| **FlacCompagnon, current**     |      **551/572 (96.33%)** |            **550/572** |        **21/179** |
| Derrien’s scripts under Octave |          505/572 (88.29%) |                424/572 |            33/179 |
| LAC 2.0.5                      |          217/572 (37.94%) |                      — |             6/179 |

The recent transcoding work took **about 14 hours** of development and validation, including the follow-up on mono MP3. On the timed 32 WAVs, LAC’s overall scan took **27.06 s**, the FlacCompagnon prototype with AAC confidence took **204.85 s**, and the accelerated Octave scripts took **279.02 s**. In the separate paired run, AAC arithmetic optimization reduced FlacCompagnon’s time from **207.30 s to 177.28 s** with identical output. The [protocol and per-file data](docs/research/transcoding/comparison/README.md) identify what each run measured. LAC exposes a single overall verdict, and the musical witnesses have unknown production histories.

The CSV includes `transcode_signatures` and `aac_confidence`. The score is exported as `lattice_score`, and shown in the Detection column's tooltip. An empty value means the search was skipped or did not complete. Common reasons include digital silence, an unsupported sample rate, a short file or a decoding error.

The spectral cut-off is still **measured and displayed**, but no longer produces a verdict. A sharp drop below Nyquist is consistent with a lossy low-pass, and equally consistent with an acoustic master, a 1960s tape or a deliberately filtered signal; no threshold separates them. It is information, not an accusation.

**Estimated bitrate.** Enable **Est. bitrate** next to **Bitrate** to compare the audio bitrate with the estimate inferred from the spectral cutoff.

| File                             | Bitrate  | Est. bitrate         |
| -------------------------------- | -------- | -------------------- |
| Genuine 320 kbps MP3             | 320 kbps | 320 kbps             |
| 320 kbps MP3 made from a 128 one | 320 kbps | ⚠ 128 kbps           |
| Genuine FLAC                     | 900 kbps | 900 kbps             |
| FLAC made from a 192 kbps MP3    | 900 kbps | ⚠ 192 kbps           |
| Opus, mono or DSD (not testable) | 128 kbps | 128 kbps, greyed out |

A lossy encoder removes the treble above a limit that depends on its bitrate, and saving the result at a higher bitrate does not bring it back. The estimate looks for such an abrupt cut and compares it with reference encodes measured on the project's own synthetic corpus (LAME, FFmpeg AAC, Apple AAC, Vorbis). Treble that merely fades, as in a dark recording, never lowers the number. A cut alone never makes a lossless file Fake: without the codec lattice to confirm it, the lower number carries no ⚠. Encoders choose their own limits, so this is a reason to listen, never proof. See [Estimated bitrate](docs/spectral-cutoff.md#estimated-bitrate).

**DSD authenticity (fake-DSD detection).** DSF/DFF headers are parsed natively (magic bytes, 1-bit rate → DSD64/128/256, channels, DST flag) — that authenticates the container exactly. The content check decodes the stream (natively for the profiles listed under [Supported formats](#supported-formats)) and looks for a _digital brick wall_ at a PCM source's Nyquist frequency: genuine DSD blends smoothly into the sigma-delta noise shaping (measured ≈ 3 dB step across 22.05 kHz on ground-truth files synthesized with a delta-sigma modulator), while DSD converted from 44.1/48 kHz PCM shows a ≈ 50 dB cliff there. A drop ≥ 30 dB flags the file as **Upsampled** (PCM-sourced DSD).

**Verified quality badges.** Files earn a small badge next to their format — **Hi-Res** for PCM above 48 kHz or 16-bit, **DSD64/128/256** for DSD — but only when the track contains signal and no detection contradicts the claim (no upscaling, no upsampling, no transcoding). These are custom chips, not the official trademarked DSD / Hi-Res Audio logos, and unlike those logos they are backed by the analysis: a 96 kHz file that is really an upsampled CD gets flagged, not badged. A grey `?` badge means the container is authentic but the content could not be analyzed (for example an out-of-profile DSD file without ffmpeg).

### Known limitation: naturally "dark" recordings

All cut-off-based detection assumes genuine music has energy up near Nyquist. Acoustic, classical and older (ADD / analog-tape) recordings often have almost nothing above ~16–18 kHz _by nature_, so their spectrum rolls off early. This used to make them read as **Transcoded?**, which is why that verdict no longer exists: the transcoding test now looks only for a codec's quantization lattice, which a dark master does not have. The cut-off is still shown, and the spectrogram is still the place to look when something seems off.

---

## Getting started

### Prerequisites

- [Rust](https://rustup.rs/) (stable) and Cargo.
- [Node.js](https://nodejs.org/) 22+ and npm.
- Tauri v2 system dependencies for your OS — see <https://v2.tauri.app/start/prerequisites/> (on Linux: `webkit2gtk`, `libayatana-appindicator`, etc.).
- **autoconf, automake and libtool** — build-time only, for the Opus encoder. The `audiopus_sys` crate compiles a vendored libopus with the autotools, so `autoreconf` has to be on `PATH` or the build stops at "Failed to autogen Opus". Most Linux setups already have them; macOS does not:
  - macOS: `brew install autoconf automake libtool`
  - Debian/Ubuntu: `sudo apt install autoconf automake libtool`
- **ffmpeg** — optional, only for decoding DSD content for analysis and spectrograms. Install it with your package manager:
  - macOS: `brew install ffmpeg`
  - Debian/Ubuntu: `sudo apt install ffmpeg`
  - Windows: `choco install ffmpeg` (or download from ffmpeg.org and add it to `PATH`)

`ffmpeg` is located automatically when an optional compatibility decoder is needed (`PATH` and common install locations, or `FLACCOMPAGNON_FFMPEG`). Qualified PCM, DSF/DFF DSD64/128/256/512, DST64/128/256 and SACD ISO programmes decode natively. Other existing uncompressed DSD clock/layout profiles can use compatibility decoding. Failed, unsupported or header-only content never receives a completed native-content badge.

**Optional, for the online tag lookup:** a free [Discogs personal access token](https://www.discogs.com/settings/developers) if you want Discogs results alongside MusicBrainz. Save it from the search pop-in to the system credential store. Linux needs an available, unlocked Secret Service provider, such as the desktop's password manager. The OS may request permission to access its store. MusicBrainz needs no key, and the whole feature is optional — the app works fully offline without it.

### Notable dependencies

Nothing links against a system library: the two C codecs used for conversion (libopus, LAME) are vendored and built from source, so a finished binary needs nothing installed beyond Tauri's own runtime prerequisites (and the optional ffmpeg above). Building one, on the other hand, needs the autotools listed under Prerequisites — libopus is configured with them.

| Crate                                                                                           | Used for                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`symphonia`](https://crates.io/crates/symphonia) / [`claxon`](https://crates.io/crates/claxon) | Audio decoding; `claxon` also drives the fused FLAC + MD5 pass.                                                                                                     |
| [`lofty`](https://crates.io/crates/lofty)                                                       | Reading and writing tags and cover art across every supported container.                                                                                            |
| [`cpal`](https://crates.io/crates/cpal)                                                         | Audio output for in-app playback (footer transport, click-to-preview from the table).                                                                               |
| [`reqwest`](https://crates.io/crates/reqwest)                                                   | The online tag lookup and the update check — the only crate here that touches the network. Uses **rustls**, so no system OpenSSL is required.                       |
| [`base64`](https://crates.io/crates/base64)                                                     | Moving cover-art bytes between the Rust core and the webview.                                                                                                       |
| [`flacenc`](https://crates.io/crates/flacenc)                                                   | Conversion panel's FLAC encoder — pure Rust, no C toolchain required.                                                                                               |
| [`hound`](https://crates.io/crates/hound)                                                       | Conversion panel's WAV encoder (also used by the test suite's own WAV fixtures).                                                                                    |
| [`audiopus`](https://crates.io/crates/audiopus) / [`ogg`](https://crates.io/crates/ogg)         | Conversion panel's Opus encoder (`audiopus` wraps `libopus`) and the Ogg container muxing around it (`ogg`, pure Rust) — Opus packets alone aren't a playable file. |
| [`mp3lame-encoder`](https://crates.io/crates/mp3lame-encoder)                                   | Conversion panel's MP3 encoder, wrapping LAME.                                                                                                                      |

### 1. Install dependencies

```bash
npm ci
```

### 2. Run in development

```bash
npm run tauri -- dev -- --locked
```

### 3. Build a release bundle

```bash
npm run tauri -- build -- --locked
```

The installer/app bundle is written to `target/release/bundle/`.

Native dev/build commands verify the Aède revision checked into `Cargo.toml` and `Cargo.lock`; they do not look up a release or update dependencies. CI, documentation and release builds use this same reviewed source. Cached dependencies allow offline compilation with Cargo's `--offline` flag. No sibling Aède or Phémios checkout is required. Updating shared audio is a separate, explicit `npm run audio:prepare` operation; review and commit the resulting dependency changes after validation. See [shared audio preparation](docs/shared-audio.md).

Build the standalone command separately with `npm run build:cli`. The binary is `target/release/flaccompagnon` (or `.exe` on Windows).

> **Cross-platform note:** native desktop apps are normally built **on** their target OS. Build the Windows app on Windows, the macOS app on macOS, and the Linux app on Linux. The easiest way to produce all three from one place is a CI matrix (e.g. GitHub Actions) that runs `npm run tauri build` on `windows-latest`, `macos-latest`, and `ubuntu-latest`.

---

## Contributing

See the [contribution guide](CONTRIBUTING.md) for project conventions and when to reuse Phémios components in the desktop app.

## Continuous integration & releases

Four GitHub Actions workflows are included:

- **CI** (`.github/workflows/ci.yml`) runs on every push and pull request: it tests the entire Rust workspace, type-checks and bundles the frontend, and compiles the workspace on Linux. A separate Windows job checks the whole workspace, including tests and platform-specific audio and credential-store dependencies. The badges at the top of this README reflect its status.
- **Docs** (`.github/workflows/docs.yml`) and **Site** (`.github/workflows/site.yml`) publish, respectively, the rustdoc API reference and the static landing page to the `gh-pages` branch (see [Documentation](#documentation-rustdoc) below for the one-time Pages setup).
- **Release** (`.github/workflows/release.yml`) builds desktop installers and standalone CLI archives for **macOS (Apple Silicon), Windows and Linux**. Use **Run workflow** to check the installers and archives before tagging. These builds are available as Actions artifacts.

Commit the intended release with matching versions in `Cargo.toml`, `Cargo.lock`, `src-tauri/tauri.conf.json`, `package.json` and `package-lock.json`. Once CI and the validation build pass, push the matching tag:

```bash
git tag -a v0.11.0 -m "FlacCompagnon 0.11.0"
git push origin v0.11.0
```

The tag starts the release build and creates a draft after all platforms pass. Review the attached installers, CLI archives and release notes before publishing. The downloads then appear on the repository's **Releases** page.

**Every release asset names its product first**, so the graphical application and the command-line archive are distinct before the platform suffix:

| Your system                 | File to download                                     |
| --------------------------- | ---------------------------------------------------- |
| Windows 10/11 (64-bit)      | `FlacCompagnon-App_<version>_Windows-x64.msi`        |
| macOS (Apple Silicon)       | `FlacCompagnon-App_<version>_macOS-AppleSilicon.dmg` |
| Linux (glibc 2.35+, 64-bit) | `FlacCompagnon-App_<version>_x86_64.AppImage`        |
| Linux (Debian / Ubuntu)     | `FlacCompagnon-App_<version>_Linux-x86_64.deb`       |

Linux builds require glibc 2.35 or later (for example Ubuntu 22.04 or later). Before upload, the release workflow repairs and verifies the AppImage launch permissions, checks its glibc requirements, and opens the packaged application under a virtual display.

The CLI archives are named `FlacCompagnon-CLI_<version>_<platform>.tar.gz` (or `.zip` on Windows).

The macOS `.app.tar.gz` is the same application as the `.dmg`, just archived. The release workflow builds with `tauri-action`, renames each artifact with its platform label, then uploads the set as a **draft** release.

### Installing on macOS

Open the DMG and drag **FlacCompagnon.app** to **Applications**. Since the app uses ad hoc signing, macOS may ask you to approve it the first time you open it. If macOS says it cannot verify the app, dismiss the alert and open **System Settings → Privacy & Security**. Under **Security**, choose **Open Anyway** when macOS offers it. [Apple's instructions](https://support.apple.com/en-us/102445)

The release workflow signs the complete app before creating the disk image, then mounts the final DMG read-only and verifies the app's signature before uploading it.

## Testing

All analysis logic lives in the `core` crate and is covered by unit and integration tests (the integration tests synthesize WAV files with known spectral properties and assert the detections; `mdct` has its own correctness tests):

```bash
cargo test -p flaccompagnon-core
```

Tag reading/writing and playlist building are tested in `flaccompagnon-services` — the tag tests write to real temporary files and read them back, so the round trip is exercised end to end rather than mocked. The CLI and Tauri crates have their own tests:

```bash
cargo test            # the whole workspace
```

Choose **Try it** on the homepage to open the [web analyzer](https://craft-and-code.github.io/FlacCompagnon/en/analyze/). Drop FLAC files or a folder onto the dashed area to analyze them in the browser. You can also drop a FlacCompagnon JSON report to review saved results on the same page. For a folder or multiple files, the desktop results table fills in as tracks finish. Double-click a completed row to see the measurements above the waveform and spectrogram. A single FLAC opens directly in this view, with labels and a progress bar while the values are being calculated. The [local build instructions](prototype/wasm/README.md) include checks against the native CLI.

### Probing one real file by hand

The transcoding detectors are the hardest part to reason about from a test suite alone: they need real transcodes, which cannot live in the repository. `core/examples/probe.rs` runs them on a single file and prints what each codec found, without going through the app:

```bash
cargo run --release -p flaccompagnon-core --example probe -- "/path/to/track.flac"
```

It reports the likelihood, the winning sample alignment and the verdict for **both** the AAC and MP3 sweeps, plus per-channel MP3 scores. Use it when the app's Detection column says something surprising — it runs the same detector code, so it separates "the algorithm is wrong" from "the app I am running was built before the algorithm changed". `--release` matters: a debug build takes minutes.

The **network is never touched by the test suite**: lookup tests exercise pure validation and bounded-buffer handling without contacting providers. Dependency audits are separate commands and need network access.

Run the full verification from the repository root:

```sh
cargo fmt --all --check
npm run check:tauri
npx tsc --noEmit
npm run build
npm test
python3 -m unittest discover -s tests -p "appimage*_test.py"
npm run check:markdown
npm run build:site
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
RUSTDOCFLAGS="-D warnings" cargo doc --workspace --locked --no-deps
```

With FFmpeg installed, also run `cargo test -p flaccompagnon-core --test loudness_reference --test dc_offset -- --ignored` for the independent reference comparisons. [Frontend checks](tests/README.md) describe the browser fixture and performance measurements. `npm test` discovers every `tests/*.test.mjs` suite, including state, detection display, stereo, search, table and website regressions.

`npm run check:tauri` compares the resolved Rust `tauri` and JavaScript `@tauri-apps/api` major/minor versions. Run it after dependency updates and before tagging: Cargo and Vite can build successfully even when Tauri rejects their version pairing during packaging.

The [security and maintenance audit](docs/maintenance-audit.md) records the 4 October 2026 fixes, measured performance improvements and remaining dependency and validation limits.

The [0.9.6 measurement audit](docs/release-0.9.6-analysis-audit.md) records the follow-up standards review, numerical corrections and performance checks for phase, stereo balance, HF Stereo, DC, discontinuities and loudness.

---

## Documentation (rustdoc)

The website's **Docs** entry opens the [user guide](https://craft-and-code.github.io/FlacCompagnon/docs/en/user-guide.html), also available [in French](https://craft-and-code.github.io/FlacCompagnon/docs/fr/user-guide.html). Each analysis has a plain-language introduction, an illustrative diagram and an expandable technical section with methods, limits and verification examples. The [CLI guide](https://craft-and-code.github.io/FlacCompagnon/docs/en/cli.html) covers installation, options, JSON reports and Aède integration. Rustdoc remains the separate API reference, linked throughout the guide.

The [web report reader](https://craft-and-code.github.io/FlacCompagnon/en/report.html) shows the track's quality and detection badges and its FLAC MD5 shield from the JSON report. **Full analysis results → Source & integrity** provides the stored verification result and copy controls for the file fingerprints.

The whole `core` crate is documented with Rust doc comments (crate-, module- and function-level), so you can browse the full API — every analysis routine, its inputs and its heuristics — as a generated HTML site. Build it locally with:

```bash
cargo doc -p flaccompagnon-core --no-deps --open
```

On every push to the main branch the `Docs` workflow (`.github/workflows/docs.yml`) builds this documentation and publishes it into the `doc/` sub-folder of the `gh-pages` branch, so it can live alongside a static presentation site served from the root of the same branch (neither overwrites the other). Enable it once under **Settings → Pages → Source: Deploy from a branch → `gh-pages` / (root)**; the API docs are then served at <https://craft-and-code.github.io/FlacCompagnon/doc/>.

### Build and preview the website

```sh
npm ci
npm run build:site
npm run preview:site
```

Use Node.js 22 or newer. Open `http://localhost:4174`. After changing content, rebuild and reload the preview. The build produces `dist-site/` and checks all generated local links, fragments, language counterparts and CLI analysis names. The **Site** workflow runs the same build on pushes affecting the site, documentation or build files, then publishes the homepage and `docs/` while preserving the separately published Rustdoc under `doc/`.

Technical English articles remain in `docs/`; French articles live in `docs/fr/`. The site renders those sources directly, so the old Markdown articles have not been deleted or copied into a second set of HTML sources. `scripts/site/` owns the catalog, beginner explanations, diagrams and templates; `site/` owns the shared visual assets and browser interactions. Update both languages together when a method changes. Any later removal or relocation of Markdown should update the generator in the same change, after the new guide has been reviewed.

---

## Output layout

Analysis alone writes **nothing**. The CLI writes PNGs and JSON reports only on request. The desktop export options include the spectrogram PNGs (_Spectrograms → Generate Spectrograms_), the CSV + JSON report pair (_Save…_), a PDF report (_Generate PDF_), and an M3U playlist (_Export playlist…_) — each written only where you point it. For a dropped folder:

```
My Album/
├── 01 - Track.flac
├── 02 - Track.flac
└── spectrograms/         ← only created when you generate spectrograms
    ├── 01 - Track.png
    └── 02 - Track.png
```

Sub-folders that contain audio each get their own `spectrograms/` folder next to their files.

### Your audio is only ever modified when you ask

**Analysis never writes to your files.** Every track is opened **read-only** to decode and measure it; the MD5 check reads the FLAC and recomputes the hash in memory without altering anything. Dropping, analyzing, generating spectrograms, saving a report and exporting a playlist all leave your audio byte-for-byte untouched.

There are **two** exceptions, both explicit, deliberate actions that never happen automatically:

- The tag panel's **Save** button writes the tags (and cover art) you edited back into the selected files — only the fields you actually changed are written, and the **audio stream itself is never re-encoded or touched**, only the metadata container around it.
- Renaming a file from the results table (click twice on its name, see [above](#1-authenticity-detections)) changes its name on disk — again, only its name: the audio and its tags are untouched.

Analysis and playback read the original audio only. Saving tags, renumbering tags, renaming tracks and adding a missing FLAC MD5 signature are explicit edits; generating spectrograms, exporting artwork, saving reports and playlists, and converting create separate output files at their chosen destinations. CSV and JSON reports, playlists and artwork exports use atomic file replacement and reject symbolic-link destinations. CSV text fields are protected against spreadsheet formulas; JSON preserves their original text.

The **conversion panel** (see [above](#10-conversion)) is a separate case: it always writes **new** files, under a destination folder you explicitly pick each time — the sources it reads from are never modified or moved.

### Network use & privacy

FlacCompagnon works **fully offline**. Two features make network requests, each only when you ask. The first is **Search online**, available in the tag panel or in the toolbar of the list opened without analysis:

- Requests go to **MusicBrainz**, the **Cover Art Archive**, and — only if you configured a token — **Discogs**, plus HTTPS image hosts referenced by those providers, including redirected artwork hosts.
- What is sent is the **search text** (artist/album, or a release ID already in your tags). **No audio, no file paths and no file contents** leave the machine. Discogs requests also send your personal access token to authenticate your account.
- There is **no telemetry, analytics or crash reporting** anywhere in the app.
- Your Discogs token is saved in the system credential store and sent only to the Discogs API. The backend retrieves it for explicit requests; saved tokens are never returned to the frontend. Artwork requests do not carry this credential. Forgetting it removes the app's entry; revoke it in Discogs settings if an older plaintext copy was exposed.

The second is **Tools → Check for Updates…**. It asks the GitHub API for this project's latest release, sending only the app's name and version in the `User-Agent`. **Download** fetches the installer for your computer from GitHub into the Downloads folder and deletes it unless it matches the SHA-256 checksum GitHub publishes; nothing is installed without your action. If a new version appears after the check, run **Check for Updates** again before downloading. The update window's **Check when FlacCompagnon starts** box, off by default, runs the same check once per launch.

Lookup requests carry a descriptive `User-Agent`, time out after 20 s and remain on HTTPS through redirects. Provider JSON responses are limited to 4 MiB and cover images to 12 MiB while reading, even without `Content-Length`. Local and embedded artwork use the same 12 MiB limit and a 64-megapixel dimension limit. Report imports are limited to 64 MiB and accept regular files only.

---

## Limitations & notes

- **Upsampling** remains a heuristic and can misfire on unusual material; a spectrogram cannot prove the original sample rate. **Transcoding** is a statistical test with known tonal false positives and a provisional calibration. **Upscaling** measures unused integer bits exactly; its additional grid estimate can miss processed sources or flag deliberately grid-like material.
- **AAC and MP3 transcode detection use separate codec-lattice searches** at their supported rates. Their calibration is preliminary; the synthetic and encoder regression suites do not establish recall or false-positive rates for a real music library. See [the method and its limits](docs/transcoding.md).
- Integer bit-depth analysis preserves every decoded bit through 32 bits. Floating-point sources have no integer precision verdict.
- FLAC streaming measurements and MD5 verification share the same decoded samples. The AAC/MP3 signature search can require a second decode at supported rates. The analyzer skips this step when every sample is zero.
- Some AAC-in-M4A exports lack timing information the decoder can use unambiguously. See [the supported timing profile](docs/shared-audio.md) for examples. This limitation affects direct decoding of those files.
- The desktop, CLI and `core::analyze_folder` share a **parallel analysis** scheduler. Files and their AAC/MP3 searches draw from one CPU budget per process. A search can use spare capacity as other files finish. The default limit is the number of logical CPUs available to the process. The desktop uses one fewer during playback, with a minimum of one, and restores the limit on pause or stop. Reports keep the input order.
- **Extended tags only offer a curated list of fields to add**, not a free-text custom key. lofty (the tagging library) can only write one of its own known tag keys, not an arbitrary made-up frame the way some tools' TXXX editors can, so a free-text field would silently do nothing for a name it doesn't recognize.
- **The online lookup matches by text, not by audio.** It uses an existing MusicBrainz ID when the files carry one, otherwise the tags, otherwise a guess from the file name. It does **not** fingerprint the audio, so a badly-named, untagged file may need the query typed by hand.
- **Playlists store absolute paths**, so they survive being opened from anywhere on the machine but break if the audio files are moved afterwards.
- **Conversion's WAV output is fixed at 16-bit PCM**, not the source's own bit depth (unlike FLAC output, which preserves it) — deliberately, to keep the encoder call unambiguous; 24-bit WAV output may follow later. **AIFF is not offered** as a conversion target despite early planning around "WAV/AIFF" — WAV alone already covers the "guaranteed-honest PCM copy" use case, and adding a second PCM container didn't carry its own weight.
- **Conversion doesn't support DSD sources** (`.dsf`/`.dff`) yet — see [Conversion](#10-conversion) above.

## Roadmap ideas

Easy future additions (the analyzer is modular): per-channel spectral analysis and ReplayGain scanning. The separate **HF Stereo** measurement now reports a high-band Side/Mid collapse when the upper-mid reference remains wide. It is still an experimental quality indicator until it has been measured against a labelled corpus of real music. The transcode detector is already _robust to_ joint-stereo coding — it tests the L, R, M and S representations, so an M/S-coded transcode is still caught; HF Stereo describes the resulting stereo width rather than codec provenance.

On the tagging side: **AcoustID/Chromaprint audio fingerprinting** so a track can be identified from its sound rather than its metadata — the way MusicBrainz Picard does. Fingerprinting needs an extra native dependency and an AcoustID API key, so it is deliberately out of scope for now.

## Projects using FlacCompagnon

- [Aède](https://craft-and-code.github.io/aede/) is a Rust music catalog that integrates `flaccompagnon-core` to analyze tracks and save analysis reports in artist or album folders, as you choose.
- [Phémios](https://github.com/craft-and-code/phemios) is a desktop music player that displays FlacCompagnon analysis results and spectrograms for tracks in its library through Aède.
- [Audio Fake Detector PRO](https://github.com/alessandrocomito/audiofakedetectorpro) offers an alternative lossless PCM verification mode through FlacCompagnonCLI, its custom command-line frontend based on FlacCompagnon.

## References

- J. Lacroix, Y. Prime, A. Remy & O. Derrien, AES 139th Convention, Paper 9416, New York, 2015 — [AES e-Library #17972](https://aes.org/publications/elibrary-page/?id=17972).
- O. Derrien, _Detection of Genuine Lossless Audio Files: Application to the MPEG-AAC Codec_, J. Audio Eng. Soc., vol. 67, no. 3, pp. 116–123, 2019 — [AES e-Library #19892](https://aes.org/publications/elibrary-page/?id=19892), [open-access preprint on HAL](https://hal.science/hal-02055742). The re-quantization transcoding detection implemented here follows the method described in this paper (scalefactor sweep, statistical E(s) < τ(s) criterion, offset/window/channel search).

### Project inspirations

- **Lossless Audio Checker (LAC)** was the original inspiration for FlacCompagnon. Its checks for upscaling, upsampling, and lossy transcoding shaped the project's goal of verifying audio presented as lossless. [AES paper](https://aes.org/publications/elibrary-page/?id=17972)
- Reviewing **Audio Inspector** prompted us to add whole-track RMS and crest factor to reports and revisit how spectral cutoff handles out-of-phase channels. It also inspired exporting a PNG spectrogram and a JSON report in one CLI command. FlacCompagnon implements these features with its own Rust analysis, renderer, and report format. [Audio Inspector (MIT)](https://github.com/rpmn0ise/audio-inspector)
- **Spek** inspired the compact single-file spectrogram layout and the idea of building the spectrogram during decoding in a single pass. FlacCompagnon implements both in its own code. [Spek (GPL-3.0)](https://github.com/alexkay/spek)
- The **SoniqTools Audio Quality Analyzer** inspired the plain-language explanations for clipping and dynamics. FlacCompagnon generates these summaries from its own track measurements. [SoniqTools analyzer](https://soniqtools.com/analyzer/) · [Terms of use](https://soniqtools.com/terms)
- **Fakin' The Funk?** inspired showing an estimated bitrate next to the bitrate of every file. FlacCompagnon uses its own method, reference encodes, and thresholds. [Fakin' The Funk? (proprietary)](https://fakinthefunk.net/en/)

## License

The desktop application, CLI, services and website source are MIT — see
[LICENSE](LICENSE). The reusable [`flaccompagnon-core`](core) analysis library
is MPL-2.0 — see [core/LICENSE](core/LICENSE). Bundled ffmpeg builds carry their
own licenses; review them before redistribution.
