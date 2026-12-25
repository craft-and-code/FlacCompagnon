# Final upsampling comparison

These public notes summarize the final experiment recorded in the comparison notebooks. The [detection guide](../../../upsampling.md#validation-study) presents the history and lists all 84 recordings. The [development notes](../development/README.md) describe the earlier experiments.

## Files and versions

- [Sources and fingerprints](sources.tsv) identifies the 84 audio inputs. [Track results](tracks.tsv) joins their provenance pages to the decisions on the published file and its five conversions.
- [File results](results.tsv) contains the 799 inputs in the last replay. It records file identity, status, the two Rust decisions and the final LAC verdict. [Group totals](groups.tsv) and [agreement by transformation](agreement.tsv) provide the denominators and comparisons.
- [Rust source fingerprints](detector.sha256) identifies the nine detector modules of the measured FlacCompagnon 0.12.1 build. The `fc_before` column is the iteration immediately preceding the shared-noise-floor change. The earlier FlacCompagnon baseline is described separately in the [development notes](../development/README.md).

The WAVs passed to both engines were the same byte for byte. The results count the standalone FlacCompagnon flag and the original macOS 64-bit LAC 2.0.5 executable’s final `Upsampled` verdict. Other LAC verdicts give no direct access to a separate upsampling decision. FlacCompagnon was run with the cache bypassed. The JSON field `detections.upsampling` was used for the synthetic controls. The music run used the authenticity-only CLI and checked the changed file again in a full JSON run.

## Preparing the recordings

Decode the FLAC without changing its PCM and keep published WAVs as supplied. Preserve the published level and rate in the reference. The experiments used FLAC 1.5.0, SoX 14.4.2 and FFmpeg 9.1 on macOS. SoX used repeatable mode, disabled implicit dither and used the very-high-quality linear-phase `rate -v -L` filter. Dither was enabled explicitly for the 16-bit intermediate.

| Variant  | Operation                                                                            |
| -------- | ------------------------------------------------------------------------------------ |
| `native` | PCM of the published recording                                                       |
| `direct` | SoX conversion to twice the published rate                                           |
| `via48`  | SoX to 48 kHz at 24 bits, then SoX back to the published rate                        |
| `ff48`   | Same 48 kHz intermediate, then FFmpeg’s default resampler back to the published rate |
| `via44`  | SoX to 44.1 kHz at 24 bits, then SoX back to the published rate                      |
| `cd`     | SoX to 44.1 kHz at 16 bits with dither, then SoX back to the published rate          |

Each conversion was written as PCM WAV at 24 bits. The [file results](results.tsv) retain the WAV fingerprints for checking a replay. The 260 synthetic files and 35 additional controls are separate from the 504 musical files. Of the 799 files, 627 are comparable for this check, with 163 at or below 48 kHz and nine unreadable inputs recorded separately.

## Results to interpret

| Operation on the 84 recordings     | Previous FlacCompagnon iteration | Final FlacCompagnon |   LAC 2.0.5 |
| ---------------------------------- | -------------------------------: | ------------------: | ----------: |
| Alerts on the published files      |                             4/84 |                4/84 |        5/84 |
| SoX direct doubling                |                            81/84 |               82/84 |       84/84 |
| 48 kHz intermediate, SoX return    |                            84/84 |               84/84 |       84/84 |
| 48 kHz intermediate, FFmpeg return |                            84/84 |               84/84 |       79/84 |
| 44.1 kHz, 24-bit intermediate      |                            84/84 |               84/84 |       84/84 |
| 44.1 kHz, 16-bit intermediate      |                            84/84 |               84/84 |       84/84 |
| **Known conversions flagged**      |                      **417/420** |         **418/420** | **415/420** |

The only decision changed by the final revision was the direct doubling of Dumpstaphunk’s _GPJ solo_. The two mean residuals differed by 2.02 dB on the relative scale, while the mean noise floors were 0.07 dB apart on the absolute scale. All 240 windows on each side supported the common 46.5 kHz transition.

Several recordings and the companion synthetic cases helped tune the detector. Alerts on published files carry different evidence from alerts on the controlled conversions. The archives describe the provenance of the published recording, which can include a filter or earlier conversion. Repeated conversions of the same track share the same source material.

## Timing protocol

The timing run used the 504 musical WAVs above on an Apple M2 Pro Mac (12 CPU cores, 16 GiB RAM, macOS 27.0.1). Recreate the six variants per recording and verify every SHA-256 against [file results](results.tsv) before timing. Use the same binaries throughout. The arm64 FlacCompagnon CLI was built at `c07b88db` with `cargo build --locked --release -p flaccompagnon-cli` and Rust 1.100.1 (SHA-256 `6982c97b0b2da50315030bd48b955347a069b59ab41b8db8d96ab154c8b410f2`). Lossless Audio Checker was the original macOS 2.0.5 x86-64 CLI under Rosetta 2 (SHA-256 `b12011501c2a34393a2fd26a0c7a221919003a3cd30a510a2f780d5c81fa6a3e`).

For each recording, read its six WAVs into the filesystem cache immediately before each tool. Start six processes, each with a separate WAV, and measure elapsed time until all finish. For LAC, run `LAC input.wav`. For FlacCompagnon, run `flaccompagnon --force --analysis authenticity input.wav`. Check the exit status and the printed verdict for each file. Sort the 84 source rows by SHA-256 and alternate which tool runs first. Replay every seventh group, beginning with the first, in the opposite order.

[Timing results](timings.tsv) gives one row per recording. Join `source` to `id` in [sources.tsv](sources.tsv). All times are elapsed seconds per group of six files. `first` gives the main run's order. Columns ending in `_repeat_s` record the second run on the 12 repeated groups. `NA` marks an unmeasured optional timing. The 84 first runs total 214.9 seconds for LAC and 202.2 seconds for FlacCompagnon, which finished first in 40 groups. The 12 repeat runs total 33.9 and 31.6 seconds, respectively. Network transfer, WAV preparation, cache warming and report export are outside the timing.
