# Analysis guide

Read the illustrated website [user guide in English](https://craft-and-code.github.io/FlacCompagnon/docs/en/user-guide.html) or [French](https://craft-and-code.github.io/FlacCompagnon/docs/fr/user-guide.html). These Markdown files are still its technical sources during validation; `npm run build:site` renders them into the site. The separate [CLI guide](cli.md) explains commands and JSON reports, and [Rustdoc](https://craft-and-code.github.io/FlacCompagnon/doc/) documents the Rust API.

[Native PNG spectrograms](spectrograms.md) explains generation, sizes, palettes and the reusable Rust renderer.

This directory documents every measurement and detection exposed by FlacCompagnon. Each page states what is measured, how the value or verdict is calculated, what the result means, what it cannot establish, and how to reproduce the check. A positive detection is evidence for the described property; a negative detection means only that this particular test did not establish it.

Streaming measurements share decoded frames, while codec-lattice searches can require additional analysis work. Measurements can therefore share a file read without sharing a conclusion. The three authenticity verdicts are deliberately independent: a file can be flagged for upscaling, upsampling, transcoding, several of these, or none.

| Kind                   | Analysis                      | Result in the app                             | Documentation                                     |
| ---------------------- | ----------------------------- | --------------------------------------------- | ------------------------------------------------- |
| Authenticity detection | Integer precision / upscaling | `Upscaled`, real bit depth, `Digital silence` | [Integer bit depth](upscaling.md)                 |
| Authenticity detection | Bandwidth / upsampling        | `Upsampled`                                   | [Upsampling](upsampling.md)                       |
| Authenticity detection | Codec re-quantization         | `Transcoded`, lattice score                   | [Transcoding](transcoding.md)                     |
| Descriptive spectrum   | Content cutoff and rolloff    | Cutoff and rolloff at 85%                     | [Spectral cutoff](spectral-cutoff.md)             |
| Channel relationship   | Dual mono                     | Fake-stereo indication                        | [Fake stereo](fake-stereo.md)                     |
| Channel relationship   | L/R polarity                  | Correlation and polarity indication           | [Stereo polarity](stereo-polarity.md)             |
| Channel relationship   | Local and band correlation    | Local phase, Band phase                       | [Local phase](local-phase.md)                     |
| Channel relationship   | L/R and Side/Mid levels       | Balance and Global Side/Mid                   | [Stereo balance](stereo-balance.md)               |
| Channel relationship   | High-frequency stereo width   | HF Stereo                                     | [High-frequency stereo](high-frequency-stereo.md) |
| Level                  | Mean displacement from zero   | DC (%)                                        | [DC offset](dc-offset.md)                         |
| Level                  | Clipping and PCM range        | Clip events, clipped samples, PCM min / max   | [Clipping](clipping.md)                           |
| Level                  | Inter-sample peak             | True peak in dBTP                             | [True peak](true-peak.md)                         |
| Level                  | Quiet-passage RMS             | Noise floor estimate and coverage             | [Noise floor](noise-floor.md)                     |
| Level                  | Whole-track sample levels     | Track RMS in dBFS, Crest factor in dB         | [Track levels](dynamic-range.md)                  |
| Dynamics               | Loud-passage crest factor     | DR                                            | [Dynamic range](dynamic-range.md)                 |
| Loudness               | Programme loudness            | Integrated LUFS                               | [Integrated loudness](integrated-loudness.md)     |
| Loudness               | Maximum momentary loudness    | LUFS-M max                                    | [Momentary loudness](momentary-loudness.md)       |
| Loudness               | Maximum short-term loudness   | LUFS-S max                                    | [Short-term loudness](short-term-loudness.md)     |
| Loudness               | Loudness variation            | LRA in LU                                     | [Loudness range](loudness-range.md)               |
| Restoration cue        | Short discontinuities         | Impulses count and locations                  | [Impulses](impulses.md)                           |
| Restoration cue        | Exact-zero gaps               | Dropouts count and locations                  | [Dropouts](dropouts.md)                           |
| DSD authenticity       | PCM-source boundary in DSD    | DSD `Upsampled` finding                       | [DSD PCM-source](dsd-pcm-source.md)               |
| DSD provenance cue     | DSD heritage in PCM           | `Hi-Res (DSD source)` badge evidence          | [DSD heritage](dsd-heritage.md)                   |
| Integrity check        | FLAC STREAMINFO signature     | FLAC MD5 status                               | [FLAC MD5](flac-md5.md)                           |

The [audio measurements index](audio-measurements.md) and [discontinuity checks index](discontinuities.md) remain as stable entry points for existing links.

The [user guide](user-guide.md#inspect-a-track) describes the exact count of decoded samples per channel and other file properties. Its [export section](user-guide.md#save-and-resume-later) lists the report formats and the results they retain.

[Whole-file MD5 and CRC32 fingerprints](fingerprints.md) complement FLAC audio-signature verification, with different behaviour after tag edits or file moves.

## Verification commands

The complete project checks are run from the repository root:

```sh
npx tsc --noEmit
npm test
npm run build
npm run check:markdown
npm run build:site
cargo fmt -- --check
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
RUSTDOCFLAGS="-D warnings" cargo doc --workspace --locked --no-deps
```

Some reference comparisons require FFmpeg. Those tests are marked ignored so FFmpeg remains optional for ordinary development. Individual pages name the narrowest useful command and their manual audio fixtures.

The [0.9.6 measurement audit](release-0.9.6-analysis-audit.md) records the standards review, numerical corrections, independent reference checks and CPU comparison for the phase, level, discontinuity and loudness measurements.

- [SolidJS interface and shared Phémios UI](shared-ui.md) — component ownership, source synchronization, appearance and verification boundaries.

- [EAC and XLD extraction evidence and current-file checks](eac.md)
