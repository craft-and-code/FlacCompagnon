# Native PNG spectrograms

Choose **Spectrograms → Generate Spectrograms** to create one PNG per listed track in table order in a
`spectrograms/` folder beside the audio. Tracks with the same filename stem in a
folder get separate PNGs, including case and equivalent Unicode spellings of
accents. The same names are used when you render a subset of the tracks from
that folder. Very long PNG names are shortened to leave room for the extension
and any disambiguating number. The source files are opened read-only. The reader chooses the audio
format from the file contents, even when the extension differs.
Successful PNGs replace previous images atomically. If the audio changes before the export is written, the previous PNG is preserved.

The live preview marks failed renders as unavailable. **Spectrogram results** shows each failed track’s path and the error, along
with the folders where PNGs were written successfully.

The complete calculation, image composition, text and PNG encoding run in Rust.
There is no Python process or external renderer. The shared native reader handles admitted PCM, DSF/DFF DSD64/128/256/512 and lossless DST64/128/256. SACD ISO input supports raw/DST programmes in 2,048-byte logical sectors. FFmpeg remains optional only for previously supported out-of-profile uncompressed DSD; it is never an extractor or image renderer.

An ISO selected in the App represents its complete preferred programme (stereo where available), not an arbitrary child track. The shared spectral and waveform APIs additionally accept checked SACD track coordinates and reject stale TOC boundaries. Encrypted sectors, physical discs and other sector geometries remain unsupported.

## Command line

Use the [CLI](cli.md) to create the same standard blue PNGs from a script. The first command saves a single image and report. The second places an image for each track in its adjacent `spectrograms/` folder, where the desktop preview can find it.

```sh
flaccompagnon track.flac --png track.png --json track.json
flaccompagnon "Music/Album" --spectrograms
```

The CLI requires `--force` to replace existing PNGs. Requesting only images skips analysis checks.

## One file without analysis

Drop one audio file on **Preview one file** on the start screen or click the block to choose it. **Spectrograms → Open File Spectrogram…** also works from the results table. The viewer shows a single file's whole-track spectrogram in Fast mode, drawn while the file is decoded, whatever the inspector's quality setting. It runs no analysis checks and writes nothing. It verifies the file before showing a cached channel. Switching back to a channel that is still rendering resumes its live preview. Click the selected channel again to retry a failed plot. A kHz scale sits on the right, and optional dashed guides at 16, 20 and 22 kHz mark the usual low-pass of MP3/AAC around 128 kbps, of MP3 around 256–320 kbps, and the full CD band. The viewer always draws live audio, even when saved views exist. The table still prefers saved PNGs. During a PNG batch, the area above the table shows each file as its columns finish. A plot is accepted only if the source still matches after the last FFT windows. Only completed images are written. See the [user guide](user-guide.md#analyze-files-by-drag-and-drop).

## Browse saved images

When you select a result, the compact preview can reuse the track’s PNG in
`spectrograms/` or the older `spectres/` folder. It uses the filename assigned by the batch export, including any number added for a duplicate base name. If several spellings match, it prefers the file with the exact export name when its PNG header is valid. An image with an invalid header does not replace the live preview, including an annotated image. Use **Compute spectrogram** in the top-right corner of that image to calculate the live preview. In **Full analysis →
Advanced → Saved images**, select a thumbnail to view a saved spectrum or
waveform at a larger size, including versions with notes. The inspector opens on the interactive spectrogram. It verifies the file before reusing a decoded preview or a spectrogram already computed in the session. With multiple saved images, the viewer shows the current position and total. Use the side buttons or arrow keys to move between images. **Save view** exports a spectrogram and the waveform of the same time range in one PNG after verifying that the audio file still matches the view. The image appears in the gallery once the save completes.

Switch to **Waveform** to read the sample peak, RMS level and crest factor for the visible interval. Each sample has equal weight regardless of the display resolution. The [whole-track levels](dynamic-range.md) in the report stay fixed while you zoom or select a channel.

## Size and color

The **Spectrograms** menu contains **Size** and **Color** submenus:

- **Standard (1200 × 627)** is the default. The height rounds 1200 × 470 / 900.
- **Large (1800 × 940)** retains the existing detailed plot.
- **Blue** matches the app’s accent and is the default. **Green**, **Amber**
  and **Violet** are other monochrome ramps with the same fixed level scale.
- **Blue / Amber** and **Violet / Amber** use two hues.
- **Blue / Violet / Amber** uses three hues. **Violet / Red / Yellow (legacy FFmpeg)**
  restores the former `intensity` hues, verified against an independently generated
  FFmpeg legend. Spectral levels, channel aggregation and geometry remain native
  Rust, so this palette does not make old/new PNGs numerically interchangeable.

Choices survive restarts. Selecting a menu item changes the preference; it does
not generate or overwrite images until **Spectrograms → Generate Spectrograms** is selected.
Existing `half` preferences now select Standard; `full` still selects Large.

The dimensions above describe the spectral area. With the default frame the
complete PNG measures 1448 × 903 or 2048 × 1216. PNG encoding is lossless.

## Reading the image

Time runs horizontally, frequency vertically up to the decoded Nyquist limit.
The right-hand color bar maps −120…0 dBFS/bin from dark to light. Colors describe
level; they do not represent detection categories or channels. No automatic
per-track gain changes that mapping.

The application signature appears at the top right, title/artist at the bottom
left, and actual decoded sample rate, available bit depth and Mono/Stereo/channel
count at the bottom right. Missing titles use the file stem. Unknown bit depth
is not guessed. DSD is explicitly labeled as a decoded PCM view.

Each channel is transformed before powers are combined, avoiding cancellation
of opposite-polarity content. A Hann-windowed FFT with 87.5% overlap is the
default. Pixel reduction retains peaks, including brief events. The footer and
PNG metadata record settings. Read the [crate contract](https://github.com/craft-and-code/FlacCompagnon/tree/main/spectrogram#readme)
for amplitude normalization and the time/frequency resolution limits.

A spectral boundary can come from filtering, recording conditions or an
encoder. It is not a proof of lossy provenance. The renderer supports optional
measured cutoff/time markers; the app does not draw a guessed cutoff line.

On the live **Advanced** spectrogram, **Lines** toggles fixed reference lines at
16, 20 and 22 kHz within the visible frequency range. They help read the graph
and do not appear in saved PNGs.

In **Advanced → Settings**, **FFT size** ranges from **256** to **16384** samples in powers of two. At 44.1 kHz, **256** spans about 5.8 ms with 172 Hz between frequency bins. **512** spans about 11.6 ms with 86 Hz between bins. Short windows localize fast attacks more closely. Longer windows distinguish nearby frequencies.

Use the left and right grips on the **Overview** waveform to adjust the time range of the spectrogram or waveform. Each grip moves one edge. Drag the middle of the frame to move the same interval along the track.

The timestamp between the playback slider and **Loop** shows where the visible interval ends.

## Reuse and verification

`flaccompagnon-spectrogram` has no app, Tauri, decoder or filesystem dependency.
`flaccompagnon-core::spectrogram` re-exports it and supplies the read-only file
adapter. Aède uses this same tagged crate through its existing core dependency.
The host chooses the signature, labels, colors, dimensions and annotations.

Rust callers can pass their own RGB colors to `Palette::monochrome(accent)`,
`Palette::two_tone(low, high)` or `Palette::three_tone(low, middle, high)`.
These are continuous level gradients with dark/light endpoints. `Palette { stops }`
supports arbitrary ordered positions; malformed stops are rejected before rendering.

For a reproducible render through the desktop application's Rust service:

```sh
cargo run -p flaccompagnon-services --example spectrogram -- input.flac output.png green
cargo run -p flaccompagnon-services --example spectrogram -- input.flac output.png blue 1800 940
```

DSD examples additionally need `FLACCOMPAGNON_FFMPEG` set to the decoder path.
Native application generation resolves it automatically for DSD only.

```sh
cargo test -p flaccompagnon-spectrogram
cargo test -p flaccompagnon-core spectrogram
cargo test -p flaccompagnon --lib spectrogram
cargo test -p flaccompagnon-cli --test spectrograms
```
