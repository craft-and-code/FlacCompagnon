# Stereo balance measurement

The balance column reports the whole-track RMS level difference between the two decoded stereo channels. It is descriptive: panning, microphone placement, mastering decisions and DC offset can all create a non-zero result without a recording defect.

## Calculation

The analyzer accumulates unweighted energy for both channels. Because RMS is the square root of energy divided by the same frame count, the difference is calculated as:

```text
right minus left = 10 × log10(E_R / E_L) dB
```

This follows the [ordinary RMS definition](https://www.mathworks.com/help/dsp/ref/rms.html). In code, the two logarithms are subtracted instead of dividing the energies first, so very unequal finite energies cannot overflow the ratio. Common gain or reversing either channel's polarity leaves balance unchanged; swapping channels reverses its sign. There is no minimum duration or absolute-level gate, so even a short, quiet, nonzero float signal has a measurement.

A positive result means the right channel is louder; a negative result means the left channel is louder. The display uses the more readable form `R +x.x dB` or `L +x.x dB`. If every sample in one channel is zero, the result is `L silent` or `R silent`; an infinite dB value is never exported. Both channels silent, invalid values and layouts other than exactly two channels have no reading.

CSV keeps the unambiguous signed form in `balance_right_minus_left_db`, plus `balance_silent_channel` for the two silent states.

## Limits

This is a broad-band, unweighted, whole-track RMS measurement. It does not model human loudness, does not establish channel assignment, and does not distinguish an intentional asymmetric mix from a wiring problem. A short loud event can dominate energy, while a frequency-specific imbalance may not be obvious in the single number.

DC is deliberately included: `mean square = variance + mean²`. Equal AC energy with different constant channel biases can therefore give a nonzero balance. That is raw signal balance, not an AC-only level comparison. Consult [DC offset](dc-offset.md) separately; removing DC here would silently change the quantity reported. Likewise, replacing it with a loudness difference would require a separate definition of channel weighting, duration and gating, as distinct from [ITU-R BS.1770-5 programme loudness](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I!!PDF-E.pdf).

Equal RMS does not imply identical channels, equal perceived loudness, or mono cancellation. Those questions need the waveform relationship, frequency content and the [phase measurements](local-phase.md). This column has no good/bad balance threshold. Accumulation requires constant memory and one energy sum per channel in the existing decode pass; the two logarithms are evaluated once at the end.

## Full-band Side/Mid

**Global Side/Mid** describes the stereo relationship across the whole decoded track. For each frame, Mid is `(L + R) / 2` and Side is `(L − R) / 2`. The result is `10 × log10(sum(Side²) / sum(Mid²))` in dB. The stereo check measures the two energies directly so that small residuals remain measurable near exact cancellation.

Identical channels give `−∞ dB`. Equal and opposite channels give `+∞ dB` and cancel in a mono sum. One silent channel gives `0 dB` because the Mid and Side have equal power. Silence, non-stereo streams and unavailable checks show a dash. Compare with [HF Stereo](high-frequency-stereo.md) to see how width changes by frequency. Panning affects this measurement, so interpret it with the [stereo balance](#calculation) and [correlation](stereo-polarity.md).

Advanced describes the stereo width as **Narrow** below −12 dB, **Normal** from −12 dB up to −3 dB excluded, and **Wide** at −3 dB or above. The FlacCompagnon thresholds put the boundaries near one-sixteenth and one-half as much Side power as Mid power. They describe the mix. A single active channel, exact mono cancellation or a likely polarity inversion is shown with its dB value alone.

**Mid energy** and **Side energy** show `sum(Mid²)` and `sum(Side²)` before the dB ratio. They depend on the track’s length, sample rate and level. The JSON object `stereo_mid_side_energy` stores the two sums as `mid` and `side`. A silent stereo track has zero energy on both sides. A track with unavailable stereo measurements omits the object.

The CSV stores the two sums in `stereo_mid_energy` and `stereo_side_energy`. It includes a numeric `stereo_side_to_mid_db` for the `measured` state. When `stereo_side_mid_state` is `mid_only` (identical channels) or `side_only` (exact cancellation in mono), the ratio cell stays empty. Both ratio cells stay empty when the ratio is unavailable.

## Tests and manual fixtures

```sh
cargo test -p flaccompagnon-core analysis::stereo
cargo test -p flaccompagnon-core --test stereo_balance --test stereo_validity
```

Analytical unit tests cover the amplitude/energy conversion, common gain, huge energy ratios, polarity-independent energy, raw DC and exact silence. Float WAV integration fixtures cover sixteen-frame excerpts from very quiet to above full scale, known constant biases and silent-channel states. Malformed-frame injection verifies that a valid prefix is withheld after invalid stereo input.

```sh
ffmpeg -n -f lavfi -i 'aevalsrc=0.1*sin(2*PI*1000*t)|0.05*sin(2*PI*1000*t):s=48000:d=5' -c:a pcm_s24le balance-left.wav
ffmpeg -n -f lavfi -i 'aevalsrc=0.1*sin(2*PI*1000*t)|0:s=48000:d=5' -c:a pcm_s24le right-silent.wav
```

`balance-left.wav` should show `L +6.0 dB` (the exact amplitude-ratio result is 6.0206 dB). `right-silent.wav` should show `R silent` and no L/R correlation. For an independent numerical check, run `ffmpeg -i balance-left.wav -af astats -f null -` and compare the two channel RMS levels.
