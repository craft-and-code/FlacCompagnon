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
