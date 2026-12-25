# Bit-depth comparison on 388 distinct WAV files

The [guide](../../../upscaling.md#validation-study) compares the four decisions by export profile. The [development notes](../development/README.md) cover the earlier trials and selection of thresholds.

## Reading the data

- [Sources](sources.tsv) identifies 24 commercial 16-bit recordings, 44 commercial recordings labelled 24-bit and 16 public concert tracks. The SHA-256 values identify the source files. The public tracks include recording pages and exact downloads. No private file paths or commercial audio are distributed.
- [Results](results.tsv) records one row per distinct stereo 24-bit WAV. Join on `source_id` for single-source trials. `generated` covers test signals and mixtures. `wav_sha256` identifies the actual comparison input. The [group totals](groups.tsv) sum the four alert columns.
- `lac` is the global verdict of the original proprietary Lossless Audio Checker 2.0.5 executable for macOS. We counted only an explicit _Upscaled_ label. A different label can conceal the result of an individual test.
- `before` is FlacCompagnon’s strict grid rule at `d590a3de`, `B` is the sparse statistical prototype, and `final` includes the local and spectral checks plus the denser Shibata range. These columns give effective depth in bits. `occupied` measures exact bit use. Each `_upscaled` column is 1 for an alert and 0 otherwise. For these non-silent 24-bit PCM files, the Rust flag corresponds to a retained depth below 24. Other authenticity flags are independent.
- `replay` marks 160 WAVs matching an earlier trial byte for byte. `wav_flac` marks 12 additional checks through the FlacCompagnon decoder and classifier using both the test WAV and a FLAC with identical PCM. All 12 decisions agreed. [Source fingerprints](detector.sha256) identify the published Rust modules and test noise. Check them from the repository root with `shasum -a 256 -c docs/research/upscaling/comparison/detector.sha256`.
- [Digital silence](silence.tsv) is a separate three-file comparison. `before_upscaled` records the behavior before the silence correction. A file of all zeros contains no evidence for a particular depth.

## Procedure and denominators

FLAC inputs were decoded with FFmpeg and checked for frame count and PCM MD5 where available. The optimized Rust depth calculation and LAC received the same WAV bytes. Of 404 trials, six duplicate WAVs and ten exploratory FFmpeg conversions were set aside. Some exploratory exports clipped badly or lacked the requested noise profile. The conversion results here describe the tested SoX profiles.

| Cohort                |    WAVs | Interpretation                                                                                                                            |
| --------------------- | ------: | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `exports`             |      96 | 16 complete 44.1 kHz tracks with exact widening, TPDF, Low Shibata, F-weighted and Shibata. Eight more tracks with the last two profiles. |
| `reduced48`           |       9 | Attenuated 48 kHz tracks quantized to 16 bits before a 24-bit Shibata export.                                                             |
| `native48`            |       9 | Same 48 kHz inputs, gain and profile, retaining 24-bit precision with independent noise.                                                  |
| `album` and `concert` |      60 | Original recordings. One commercial track has eight zero low bits throughout.                                                             |
| `control24`           |      13 | Partial silence, mixed channels, short high-precision passages, tones and noise.                                                          |
| `mixed`               |     176 | Deliberate additions to F-weighted or Shibata signals. Any alert overlooks an edit.                                                       |
| `old-mix`             |       5 | A 16-bit grid from Brave Combo with Blues Traveler mixed in at peaks of 16, 17, 18, 24 or 32 destination units.                           |
| `half`                |      14 | Every export with SoX clipping warnings repeated at half level with fresh noise. All 14 were detected again without clipping.             |
| `tone`                |       6 | Reference tones using three noise profiles at 44.1 and 48 kHz.                                                                            |
| **Total**             | **388** | **Only the first two rows form the 105 full-track conversions.**                                                                          |

For example, to prepare comparable 44.1 kHz files from a known 16-bit source without changing the level or sample rate, use SoX with implicit dither disabled. Substitute `low-shibata` or `f-weighted` for `shibata` to test the other shaped profiles.

```sh
sox -R -D source.flac -b 24 exact.wav
sox -R -D source.flac -b 24 tpdf.wav dither
sox -R -D source.flac -b 24 shaped.wav dither -f shibata
cargo run --release -p flaccompagnon-core --example bitdepth -- shaped.wav
```

`clipped_samples` records the SoX warning count. Noise sequences can recur in repeatable mode and can differ between builds. Multiple exports of the same recording are correlated. The results describe these files and cannot establish a population error rate. The three remaining alerts in `mixed` concern `one-fw-1`, `one-fw-2` and `one-sh-1`. In `old-mix`, `blend-16` still fits the original narrow tolerance.

## Timing protocol

This replay used the same M2 Pro Mac and the same executable SHA-256 values as the [Upsampling speed test](../../../upsampling.md#analysis-time-by-corpus). The 388 WAVs were reconstructed from the source fingerprints and recipes above. The 30 mixtures dithered after a signal was added, the 18 paired 48 kHz exports and the 14 half-level repeats used fresh dither draws, matching the original recipes that used unseeded SoX dither. The other 326 WAVs match [the original results](results.tsv) byte for byte. Every measured WAV was verified before either tool analyzed it.

Sort the WAVs by sample rate, frame count and then file ID. Assign six consecutive files per group, with four files in the last group. Read each WAV to warm the filesystem cache before timing each tool. Start one process per WAV and time the group from launch until every process returns. Use `LAC input.wav` and `flaccompagnon --force --analysis authenticity input.wav`. Alternate which tool runs first. Replay every seventh group, beginning with the first, in the opposite order. Preparation, checksum verification, cache warming and report export are outside the timed interval.

[Group timings](timings.tsv) reports elapsed seconds for all 65 groups. `first` gives the main run's order and the repeat columns record the second run on ten groups. `NA` marks an unmeasured optional timing. [Timed WAVs](timed-wavs.tsv) joins by `id` to the original results and by `batch` to the timings. `matches_study` is 1 for an exact copy of the historical WAV. `fc_lattice_unavailable` is 1 where FlacCompagnon reported that its MP3 and AAC search did not apply at the file's sample rate. The primary total is 121.8 seconds for LAC and 1606.7 seconds for FlacCompagnon. The reverse-order replay of 60 files totals 19.0 and 250.9 seconds, respectively.

## Timing without the MP3 and AAC search

A temporary arm64 release build at `c07b88db` retained the regular Authenticity path (binary SHA-256 `cd1a227ee24cb367f3d19d106e567f5e84013813b9031bb5feb9183b99e69aed`). In the WAV pipeline, setting `FLACCOMPAGNON_BENCH_SKIP_CODEC_SEARCH=1` made the benchmark build pass a skipped-search result to classification instead of calling the codec search. The normal depth and bandwidth checks, terminal output and CLI options remained in use. The skipped codec stage includes the secondary decode that feeds the MP3 and AAC analysis. The unmodified LAC 2.0.5 executable ran `LAC input.wav` in both passes.

The original 65 groups, cache warming, alternating order and reverse-order subset were reused. The downloaded and reconstructed inputs were verified before timing. Of the 388 WAVs, 326 share the prior timed inputs' checksums. The remaining 62 follow the same SoX recipes with new dither draws. The 47 groups that match entirely contain 280 WAVs and account for 1234.2 seconds with the search and 18.8 seconds without it. This subset holds the bytes and grouping constant across passes.

[Group timings without codec search](timings-without-codec.tsv) records the current LAC times, the FlacCompagnon times without the search, and the number of WAVs matching the earlier run in each group. In three groups of six WAVs the same temporary executable also ran its regular authenticity path, without the environment variable. Those runs took 45.2 seconds with the search and 2.5 seconds without it. The upscaling and upsampling findings agreed across the two settings on those 18 WAVs. The [input fingerprints and verdicts](timed-wavs-without-codec.tsv) join to [the previous run](timed-wavs.tsv) by file ID. `matches_authenticity_run` records exact WAV equality across runs. In the diagnostic pass every input was identical between FlacCompagnon and LAC.
