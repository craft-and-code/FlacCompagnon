# Sample-domain clipping

The clipping analysis finds runs of stored PCM samples at or very near full scale. It describes clipping in the file's sample values. It is separate from [true peak](true-peak.md), which estimates overshoot between samples after reconstruction.

The inspector distinguishes detected clipping, short peaks near the ceiling and estimated peaks above it between samples. If the clipping check finds clear headroom, **No clipping detected** also gives the measured distance from the ceiling. At least 1 dB of true-peak headroom earns the **Good headroom** description.

## PCM sample range

**Raw PCM peak**, under **Full analysis results → Additional measurements**, shows the largest absolute normalized sample across all channels. It uses the larger magnitude of the signed minimum and maximum, so values above 1 remain visible in floating-point audio. Older reports without the range can provide the raw peak when their stored clipping peak is below full scale.

**PCM min / max** gives the signed minimum and maximum of the decoded, normalized samples across all channels. The two values can differ in magnitude. `−1` and `+1` represent full scale. Floating-point samples can exceed those bounds and the range preserves their actual values. Digital silence reads `0 / 0`. If clipping was skipped or the sample stream could not be measured, the range is unavailable.

The CSV columns `pcm_min`, `pcm_max` and `raw_pcm_peak` use the measured range. When a report has no range, all three cells stay empty.

The CSV leaves `clipped`, `clip_events`, `peak_dbfs` and `true_peak_dbtp` empty if this check was skipped or decoding failed. On a measured silent track, `clipped` is false, `clip_events` and `raw_pcm_peak` are zero, and both decibel levels are empty.

The app and web reader show a dash for unavailable clipping measurements. The web report also marks clipping as unavailable in its summary. The PDF uses a dash for **Clipped samples**, and the CLI reports the check as unavailable. A measured count of zero appears as `0`.

## Calculation

Every decoded sample in every channel is tested against an absolute normalized threshold of `0.9997`. The analyzer counts all samples at or above that magnitude. A run on one channel becomes one clip event only when it reaches three consecutive threshold-crossing samples on that channel; longer runs remain one event. This prevents a single legitimate peak sample from being labelled as a clipped plateau.

The result contains a boolean clipping indication, the number of events, the number of clipped samples, and the ordinary sample peak. Runs are tracked independently on each channel. A quiet right channel cannot interrupt a left-channel plateau, and adjacent full-scale samples on different channels cannot create a run. Simultaneous clipping on both stereo channels counts as two channel events.

The sample-peak payload is capped at full scale, or 0 dBFS. Float PCM can exceed that magnitude; its actual level is retained by the true-peak meter and used separately for DR. A floating-point run above the threshold can trigger this counter without having a flat top.

## Interpretation and limits

A clip event is strong evidence of a sustained full-scale plateau in decoded PCM. It does not say whether the plateau is audible, unwanted, created during recording or deliberately used as an effect. The threshold is an engineering tolerance for normalized decoding, not a universal mastering rule. Brief clipping shorter than three samples is counted as near-full-scale samples but does not create an event.

Conversely, a file with no sample-domain clipping can still have a positive inter-sample true peak. A file with clipped samples can have a true peak whose size depends on reconstruction filtering. Read both values when assessing headroom.

## Tests and manual fixtures

```sh
cargo test -p flaccompagnon-core analysis::clipping
```

```sh
ffmpeg -n -f lavfi -i 'aevalsrc=0.5*sin(2*PI*1000*t):s=48000:d=5' -c:a pcm_s24le clean-level.wav
ffmpeg -n -f lavfi -i 'aevalsrc=clip(1.5*sin(2*PI*1000*t)\,-1\,1):s=48000:d=5' -c:a pcm_s24le clipped-level.wav
```

Unit regressions also check asymmetric stereo clipping, isolated touches spread across channels and long runs counted once per channel.

Import both files. The second should report clipping events and many clipped samples. Zoom into its waveform in Audacity to see the flat peaks.
