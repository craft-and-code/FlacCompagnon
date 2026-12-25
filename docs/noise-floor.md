# Noise-floor estimate

**Noise floor estimate** in the Advanced inspector is an approximate RMS level, in dBFS, of the quietest measurable passages on the track. Those passages can contain room tone, tape hiss, dither, the end of a note, reverb or deliberately quiet music. The result describes the supplied file. Measuring recorder or converter noise requires a controlled source and measurement conditions.

## Calculation

FlacCompagnon divides decoded PCM into complete, non-overlapping half-second windows. It subtracts each channel’s mean within the window, averages the resulting power across samples and channels, and converts it to dBFS. The calculation is unweighted and includes the full decoded bandwidth. Summing channel powers preserves signal that would cancel in a mono mix. The final partial window is left out.

A window is eligible when it has positive power and at least 90% of its frames contain a nonzero sample in at least one channel. This keeps digital silence, constant DC and heavily zero-padded passages from setting the floor. With at least 20 eligible windows, the estimate uses their tenth percentile by nearest rank. FlacCompagnon reports it only if it is at least 20 dB below the median window level. The coverage and separation thresholds are conservative conventions for this feature. A steady track or a short clip can therefore show **Cannot estimate** even when it contains audible noise.

CSV includes the estimate in `noise_floor_dbfs` and leaves the cell empty if there is no estimate.

## JSON report

The optional `noise_floor` object records the evidence. A measured example is:

```json
{
  "noise_floor": {
    "window_secs": 0.5,
    "complete_windows": 100,
    "eligible_windows": 96,
    "quiet_percentile_dbfs": -63.25,
    "median_dbfs": -18.0,
    "estimate_dbfs": -63.25
  }
}
```

Both percentile fields and the estimate are `null` when fewer than 20 windows are eligible. With enough windows and insufficient separation, the percentiles remain available and `estimate_dbfs` is `null`. When the check was skipped or the report predates it, the object is absent. Reanalyze the audio with **Noise floor estimate** selected to update an older report. The CLI name is `noise-floor`.

## Verification

`cargo test -p flaccompagnon-core noise_floor` covers known window RMS, DC, opposed channels, steady audio, short tracks and exact-zero padding. The measurement contributes no authenticity or quality verdict.
