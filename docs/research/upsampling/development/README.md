# How the upsampling detector evolved

This is the public version of the development notes from the FlacCompagnon comparison with Lossless Audio Checker 2.0.5. See the [detection guide](../../../upsampling.md) for the current method and the [final comparison](../comparison/README.md) for the dataset, protocol and results.

## Sampling across the track

The old mono detector could miss a conversion after a leading silent passage or when two channels carried opposite-polarity versions of the same signal. We moved to bounded, whole-track sampling and kept evidence separate for each channel. Reversing the two halves of a mixed-bandwidth test then gave the same result. The ordinary rate and persistence thresholds were held fixed during this step.

On the first 260 WAVs, nine files failed to decode and 163 readable files were at or below 48 kHz. Among the 88 comparable files, three decisions changed. The new detector detected the two cases with early silence or opposite polarity, and cleared the alert on the mixed-bandwidth file that began with the converted passage. Five native pure-tone controls still tripped the bandwidth heuristic.

## Locating a drop within a quiet spectrum

The first 12 recordings exposed a second problem. Neither broadening the candidate frequencies around the expected cutoff nor reducing the share of agreeing windows to 50% recovered any of the missed musical conversions. The failure was the evidence within each window. Averaging power over time on each channel made weak treble easier to measure. A local passband reference gave the transition and residual a scale. The detector then looked for the same transition across active windows. A complementary local MDCT test kept sensitivity to conversions with corroborated clipping.

The first check improved from 0/60 to 60/60 known musical conversions. The 12 published versions went from zero alerts to one. The new alert also occurred in LAC, on the DPA 4006 microphone track from a documented piano session. The source documents the project and released sample rate. The digital stages before publication are less certain.

A follow-up corpus of 16 concerts was selected before the verdicts were read. Both engines left all 16 published tracks without an alert. FlacCompagnon detected 80 of 80 prepared variants on the unchanged detector and LAC detected 79. Studio productions, analog transfers and recordings with particularly little ultrasonic energy broadened the later comparisons.

## Explaining the remaining disagreements

- On the first studio and analog-transfer corpus, the interim Rust detector found 77 of 85 conversions. Several failures were concentrated in the quietest material. Estimating the phase consistency of a weak, mirrored interpolation image recovered six of the eight missed conversions. An independent ultrasonic line and an overly strong image remained controls.
- Some conversions had a shared transition despite a treble peak on one channel. We checked the shape against each channel’s local reference and retained the time-persistence requirement independently for every active channel. A quiet or wideband channel can supply different evidence from its neighbour.
- One more conversion had a noise floor of comparable absolute power on the two channels despite one relative reading just above the ordinary limit. We added a tightly bounded test for that case, using a common transition, a stable, nearly flat noise floor, and a steep descent between the two adjacent bands. Earlier variants flagged synthetic native filters. The final controls include abrupt filters, gradual roll-offs, swapped channels, large bass levels and a wideband channel paired with a converted one.

The stages reuse some of the same recordings. The tables for each stage describe the corpus and code available at the time. The [final comparison](../comparison/README.md) uses the last detector snapshot across all five groups.
