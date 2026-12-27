# How the transcoding detector evolved

The [validation guide](../../../transcoding.md#validation-study) presents the outcome and the [benchmark protocol](../comparison/README.md) defines the comparable runs. The recent work took **about 14 hours** of development and validation, including the follow-up on mono MP3. The estimate sums the recorded work sessions.

## From one passage to repeatable evidence

The initial Rust detector searched a single group of energetic frames per codec. It used the requantization method from [Olivier Derrien’s AES paper](https://hal.science/hal-02055742). We compared the independent Rust implementation with Olivier's reference scripts and the LAC executable. Known AAC and MP3 conversions supplied the expected last codec. The recordings that supplied the conversions also provided useful witnesses, although their earlier encoding history is often unknown.

We first varied the selection of loud passages and inspected the phase and clipping of the chosen material. Avoiding full-scale samples in the MP3 search helped when saturation obscured the grid. Agreement between independent passages removed many isolated cross-codec responses. In the presence of AAC, the fallback MP3 signature now requires matching later peaks and agreement among the left, right and Mid measurements. That recovered the known MP3 family on _First Flight_ while keeping its AAC evidence.

## Locating the AAC grid at high bitrates

We compared shifts in steps of 128 samples and exact candidate positions across independent passages. Ranking can consider coefficients that round to zero to locate a grid. The score used for a finding excludes all-zero trials. A second search at one eighth amplitude can recover hard AAC conversions. This search operates on temporary PCM and uses the same significance thresholds. A one-thirty-second attenuation was explored. The validated build uses the one-eighth retry.

The stable AAC indicator checks a candidate across three sample shifts and two more groups. Treating this check as a condition for detection would have lost 29 genuine conversions in the corpus. We kept it as an indication of repeatability. It marks all six remaining false alerts on the twelve additional synthetic PCM controls as uncertain.

## Reducing the calculation cost

The final AAC arithmetic reuses quantization factors, evaluates the coefficient power through square roots and shares the squared norm for blocks that round entirely to zero. A conservative margin sends borderline results to the direct calculation. The paired test on 32 WAVs preserves the scores, positions, families and confidence exactly and reduces elapsed time by 14.5%. The two known AAC examples that depend on the one-eighth retry also retain their findings.
