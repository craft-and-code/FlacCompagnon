# Transcoding comparison

The [transcoding guide](../../../transcoding.md) describes the detector. The [development notes](../development/README.md) record the decisions behind it. The recent work took **about 14 hours** of development and validation, including the follow-up on mono MP3. The estimate sums the recorded work sessions. The benchmark tables report elapsed times for individual runs on the same input WAVs.

## Corpus and decisions

The main corpus contains 751 WAVs. It includes 572 known conversions and 179 witnesses. Public recordings used for the successive batches are listed in [sources.tsv](sources.tsv). The witness group also includes material from a local library, alternate-rate copies and two synthetic noises. Different versions of a recording are correlated and the corpus was used to develop the detector.

FFmpeg 9.1 prepared the common stereo 24-bit PCM and made the reference conversions using native AAC and AudioToolbox AAC at settings of 256 kbps, and LAME MP3 at 320 kbps. Shine 3.1.1 at 320 kbps used an intermediate 16-bit PCM. The WAVs were checked against recorded SHA-256 fingerprints before reanalysis. The corpus contains both native and resampled rates at 44.1 and 48 kHz. The nominal bitrate settings can differ from the actual output.

[results.tsv](results.tsv) contains the codec labels on all 751 files. `M` means MP3, `A` means AAC and `MA` indicates both. A hyphen means no codec alert or, in the ground-truth column, a witness. Local-library recordings have no public SHA-256 entry. FlacCompagnon initial is the detector in repository snapshot `3532bd7c742825d1348812b87e13096c9840c0b2`. For 216 WAVs, we matched a recorded initial verdict to its fingerprint. We reran the initial detector on 535 WAVs. For part of that replay, a codec could stop at the first positive alignment. This gives the same binary result as testing whether the maximum crosses the threshold. We verified that approach against the full scan on 32 tracks and 14 synthetic controls. The current column uses the archived measurements with the final rules. We reran the release-build detector on the same 32 WAVs and two specific AAC controls after optimizing the arithmetic. [Detector source fingerprints](detector.sha256).

The two reference tools use their own settings. **LAC 2.0.5** reports an overall verdict. We count only its `Transcoded` result. **Olivier Derrien's AAC 1.4 and MP3 1.1 research scripts** return independent maxima by codec. Each uses its own significance threshold, 0.031 for AAC and 0.025 for MP3. We checked the optimized Octave harness against selected direct calls to the original functions. Audio and third-party scripts are kept outside this data release.

[pcm.tsv](pcm.tsv) gives the measured results for two short synthetic noises in the corpus and twelve additional synthetic signals. For these signals, an alert is a confirmed false positive. A musical witness can have unknown encoding history. An alert on it calls for investigation.

## Timing

[timings.tsv](timings.tsv) gives two sessions on the same 32 WAVs made from eight complete CC0 recordings.

- **Three-tool comparison.** The FlacCompagnon research executable ran the multi-passage prototype with AAC confirmation, including the WAV read and diagnostic output. LAC ran its standard macOS x86-64 command under Rosetta. The AAC and MP3 reference scripts ran successively under GNU Octave 11.3.0 with six processes per model, vectorized transforms and accelerated calculation of rounding errors. Preparation could continue in the background. Each tool ran once per WAV.
- **Paired optimization run.** Two Rust release builds ran successively with alternating order per file. We measured the detector, including MP3 and AAC confidence, after loading and deinterleaving the PCM. The optimizations preserve every result field on this set. [The two additional ÷ 8 tests](aac-eighth-gain.tsv) use the same paired measurement and are outside the 32-WAV totals.

Each row records elapsed seconds. The sessions serve different comparisons, so use the paired run to calculate the optimization gain. No aggregate runtime was measured across all 751 files.
