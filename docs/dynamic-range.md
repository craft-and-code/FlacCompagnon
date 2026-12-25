# Dynamic range estimate

The `DR` column is a DR-meter-style crest-factor estimate: the file's sample peak compared with the RMS of its loudest sustained passages. It describes level dynamics, independently of losslessness, provenance and loudness normalisation.

## Whole-track levels

**Track RMS** measures the unweighted level across all decoded samples. Each channel has equal weight. Silent channels, pauses, DC and the last partial block all count. **Crest factor** compares the largest absolute sample on any channel with that RMS. The sample peak includes float values above full scale.

```text
power = sum(sample²) / (frames × channels)
Track RMS (dBFS) = 10 × log10(power)
Crest factor (dB) = 20 × log10(sample peak / sqrt(power))
```

A sine with a sample peak of 0.5 and complete periods measures −9.03 dBFS RMS and 3.01 dB crest factor. Appending an equal duration of silence lowers the RMS by 3.01 dB and raises the crest factor by 3.01 dB. DR can stay unchanged because it selects the loudest blocks.

The **Dynamic range** check provides both values even on short tracks. They appear in **Levels & dynamics**, optional table columns and PDF track pages. CSV and JSON use `rms_dbfs` and `crest_factor_db`. Digital silence has no finite RMS in dBFS and no defined crest factor. Silence, skipped checks and unavailable data show a dash, empty CSV cells and JSON `null`. The two fields may be absent from older reports.

The inspector uses the existing DR bands for the plain-language summary. It shows **Good dynamic range** from 12 dB, **Moderate dynamic range** from 8 to below 12 dB, and **Limited dynamic range** below 8 dB. The accompanying crest factor gives the difference between the highest peak and the overall track level. When only the crest factor is available, the summary gives that difference on its own.

## Calculation

The decoder accumulates the mean square of each frame into blocks of 131,072 frames, roughly three seconds at 44.1 kHz. A trailing partial block is included only when it contains at least one quarter of that size. At the end, blocks are sorted by energy; the loudest 20%, rounded up to at least one block, are averaged. The output is:

```text
DR = 20 × log10(sample peak / RMS of loudest blocks)
```

This follows the basic idea of comparing peak level with loud-passage RMS. It deliberately uses a fixed frame count, so the block duration varies with sample rate; at 96 kHz it is about 1.37 seconds rather than three.

Float PCM can store magnitudes above full scale. DR uses their actual sample peak without clamping it to 1.0, so multiplying the entire signal by a constant gain does not change its crest factor.

## Interpretation

Higher values mean more crest factor in the selected loud passages. The interface uses a green cue at 12 dB and above and a warning cue below 8 dB. Values between these boundaries are descriptive. A high DR value does not prove that a master is preferable, and a low value does not prove clipping or poor audio quality.

No reading is produced for silence, a zero sample peak or an invalid loud-passage RMS. The ordinary sample peak is used, so this value should not be confused with the [true peak](true-peak.md) result.

## Limits

This is not the official output of a particular DR Meter release and not an EBU loudness-range measurement. Different block sizes, weighting, gating and peak definitions can produce different numbers. Short tracks have few blocks, and a loud isolated event can influence both peak and the loudest-block selection.

For perceived programme loudness use [Integrated loudness](integrated-loudness.md); for variation in loudness over time use [Loudness range](loudness-range.md).

## Tests

```sh
cargo test -p flaccompagnon-core analysis::analyzer
```

Analytical tests cover the 3.0103 dB crest factor of a sine, including float peaks of 0.9 and 1.8, plus an independently specified six-block fixture whose loudest 20% is two blocks.

A useful manual comparison is a quiet sine and the same sine with a short high-level burst. The burst should increase sample peak much more than the loudest-block RMS, increasing the displayed DR. This demonstrates the defined calculation rather than an external standard.
