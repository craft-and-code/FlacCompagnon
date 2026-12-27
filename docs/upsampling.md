# Upsampling detection

`Upsampled` means that every active channel has a persistent, steep drop in spectral energy followed by a low residual. This is compatible with a lower-rate source. A native recording with a sufficiently sharp low-pass filter can give the same result. The [validation study](#validation-study) compares the detector with LAC 2.0.5 and links to the recordings used.

## Time and channel coverage

The detector runs on PCM above 48 kHz. During decoding it takes the last 2,048 samples per channel of each complete 4,096-frame period. When the grid reaches 480 positions it doubles the spacing between retained candidates. It also keeps the latest complete candidate. The final selection spans the grid, including both ends, with at most 240 positions shared across channels. Memory stays bounded even when the decoder has no reliable duration.

Each channel is measured independently. A window with a peak MDCT coefficient below `1e-7` is silent and supplies no vote. A silent channel is ignored. Silence alone cannot trigger a finding. Opposite-polarity channels cannot cancel each other.

## Measuring the average spectrum

For each active window, apply a squared Hann taper and compute a 2,048-point FFT in double precision. Group the first 1,024 bins into 128 bands of eight. Each band spans 375 Hz at a sample rate of 96 kHz. Average **squared magnitudes in linear units** over bins and then windows. Convert the resulting channel spectrum to dB. Averaging complex coefficients would allow phase cancellation. Averaging dB would hide intermittent energy in a mostly quiet band.

Search from 9.375% to 75% of Nyquist (bands 12 to 96). For each boundary, use the mean band level in dB from 75% to 90% of its frequency as the local reference. From 120% to Nyquist, check both the mean linear power and the strongest band. A narrow ultrasonic spur can therefore disqualify an otherwise quiet tail.

1. Compare adjacent spans on either side of the boundary. Each spans 6.25% of the trial frequency, rounded up to at least two bands. Retain the steepest drop of at least 18 dB that passes the following checks.
2. The reference can lie up to 110 dB below the strongest band. All bands in the reference region must stay within 15 dB of its mean. This admits quiet treble while rejecting isolated lines and large gaps.
3. The span immediately after the boundary must average at least 32 dB below the reference. The mean residual must be at least 40 dB down and its strongest band at least 24 dB down.
4. Revisit **the same boundary** in each active window. A supporting window needs an adjacent drop of at least 12 dB and a mean residual at least 24 dB below its own local reference. A loud filtered passage alone cannot establish persistence.

## Comparing the transition across channels

An accent in the reference region can exceed the 15 dB upper limit on one channel even when the same filter affected both. When the independent checks fall short, a multichannel file has one additional test using the original FFT powers. An existing positive result is preserved.

- On each active channel, find the steepest qualifying average drop, allowing a band **above** the usual reference limit. A gap more than 15 dB below the mean still rules it out. At least one channel must satisfy both limits. A mono signal, or two channels with the same excessive peak, cannot establish this evidence.
- All active channels must select the same FFT band. Subtract each channel’s own reference level in dB. From the start of the reference region through the last band of the span immediately after the drop, compare the highest and lowest normalized levels at every band. Allow at most 6 dB of spread, the same factor of two in amplitude used to mark a local crossing. This limits how much a gain difference or a narrow peak can influence the comparison.
- Each channel must still pass the original step, residual and persistence tests at that boundary, including at least three matching windows and **70% of its own active windows**. A wideband channel can veto the result. No votes transfer between channels. This check uses the unmodified spectrum even when the independent test also looks for an interpolation image.

In one 48 to 96 kHz conversion, a band in the reference region was 18.5 dB above its mean on one side and just under 15 dB above it on the other. The normalized shapes differed by at most 4.8 dB and both channels had a drop at 23.25 kHz in all 240 windows. This example informed the rule. The tests also synthesize a known doubled Fourier series and vary the peak, gain, polarity, channel order, residual and proportion of matching windows.

## Checking a shared noise floor

When the treble is very quiet, the same absolute noise can be more than 40 dB below one channel’s reference but slightly closer to the other. The detector only considers this possibility on channels without a qualifying average drop. It retains the steepest remaining transition within one doubling of residual power (about 3.01 dB) of the ordinary 40 dB depth. This candidate cannot pass on its own.

- At least one active channel must pass the ordinary depth test at the same FFT band. All channels must meet the usual transition, peak, reference and time requirements, including 70% agreement per channel. The 6 dB shape comparison still applies. Neither an excessive reference peak nor removal of a mirrored image can help this test.
- Compare the **absolute** time-averaged power of every residual band on every active channel. The largest must be at most twice the smallest. No single active window may have more than twice its channel’s average residual power. These limits reject narrow lines, uneven noise floors and bursts.
- A single step between flat regions gives little information about the filter. The two bands immediately on either side of the candidate must show a descending slope on every channel. The first band must be at least 6 dB below the local reference and the second at least 6 dB above the mean residual. To reject gradual roll-offs, the 12 dB drop required across neighborhoods in each matching window must also appear between these two bands in the mean spectrum. This extra condition applies only to borderline residuals. A native filter with a similar slope can still pass.
- Each channel’s mean residual power must also be at most twice the expected level of ideal 24-bit rounding noise. With samples normalized to ±1, a uniform rounding error has variance `(2⁻²³)² / 12`. The unnormalized FFT multiplies that variance by the window energy `2048 × 35 / 128` (the mean of the eighth power of sine is 35/128). This fixed scale makes the exception conservative even on files with a different declared bit depth. It does not identify an actual quantizer.

On a quiet 96 → 192 kHz conversion used to design this check, the two relative residuals measured −40.93 and −38.91 dB. Their absolute mean levels differed by 0.07 dB. All residual bands across both channels spanned 2.17 dB. The factor of two is an engineering margin for this type of floor. The displayed value remains the loudest measured relative residual. Within that margin the number alone cannot establish that clipping contributed.

## Separating a weak interpolation image from noise

When a signal is interpolated by two, a small copy of its bass can appear in reverse order near Nyquist. On quiet piano recordings, this copy can dominate the mean residual even when there is a sharp transition and little independent ultrasonic energy.

If neither ordinary measurement reaches 70% agreement, the detector makes one more check on that channel. It pairs each of the first 128 positive FFT bins with the bin reflected around half Nyquist. With a 2,048-point FFT the partner of bin `k` is `1024 − k`. The two complex values are multiplied without conjugation because the reflection already reverses phase. The even window spacing preserves the phase relation.

- Require at least 16 active windows and 16 qualifying pairs. This limits the influence of short excerpts and isolated tones.
- The upper bin must be at least 60 dB below its partner in total power. Squared coherence, the squared magnitude of the summed products divided by the product of the two summed powers, must reach 0.8.
- The mean of the unit product vectors must have magnitude at least 0.7. The corresponding magnitude for the bass alone must be at most 0.5. Zero vectors contribute zero. This checks phase across quiet passages and rejects fixed phases.
- In each window, exclude only the qualifying upper bins still at least 60 dB down and within 30° of the summed product direction. All other bins keep their measured power. Recompute mean and peak residuals over the original bandwidth. The reported residual for this measurement excludes the identified image.
- Look for a drop within four bands of half Nyquist (band 64). A finite filter can reach its steepest slope later. In that case the reference must still end at or below half Nyquist, and the first four bands above it must already average at least 6 dB below the reference. The usual drop, depth and persistence requirements still apply.

These are engineering margins. In a calibration set of six 48 → 96 kHz conversions with weak treble, the aligned component affected dozens of bins per channel. Separate tests use Fourier interpolation with a known alternating gain error, a phase change, an unrelated ultrasonic line and an excessively strong image. A different rate ratio, variable phase or a strong residual can defeat this check. No bin is removed from the audio or the displayed spectrum.

## Local crossings and clipping

A second measurement looks for a −6 dB crossing in each window's MDCT, grouped into the same 128 bands. The reference must be within 48 dB of the strongest band, with no gaps more than 15 dB below the reference. Interpolate the crossing between averages over roughly 5% on either side, with at least two bands per side. Measure the drop at 110–120% of the trial frequency and the residual from 120% to Nyquist.

| Minimum attenuation     | Ordinary window | With corroborated clipping |
| ----------------------- | --------------: | -------------------------: |
| Near the transition     |           32 dB |                      18 dB |
| Mean residual power     |           40 dB |                      20 dB |
| Strongest residual band |           24 dB |                      12 dB |

The relaxed thresholds apply only when at least 1% of the samples have absolute magnitude between 0.9997 and 1.0 and the residual is consistent with clipping. The detector transforms the signs of those samples, with zeros elsewhere. Clipping removes the excess at each peak, so the high-frequency residual should oppose this signed mask. Their normalized dot product in the upper band must be at most −0.45.

Local crossings must agree with the channel median within 6.25% or two bands, whichever is larger. This measurement can still locate a stable edge when a minority of wideband passages raises the mean spectrum's noise floor.

## Decision and limitations

For each channel, use the measurement with more supporting windows. A tie favors the interpolated local crossing. The two counts are never added. Every active channel needs at least three matching windows covering at least 70% of its active windows. The detail reports the highest channel edge and the loudest channel residual. These can come from different channels. The displayed [FFT cutoff](spectral-cutoff.md) remains a separate measurement on the mono mix.

These engineering margins were checked on synthetic signals and twelve published recordings with five controlled conversions each. Some musical references were 80–100 dB below the strongest band. On the synthetic controls, typical local drops were around 60 dB after ordinary conversion, 25 dB with clipped peaks and 18 dB for gradual filters. Median clipping projections ranged from −0.77 to −0.59. The same material informed the thresholds, so these checks cannot estimate accuracy on unseen music.

A native brick-wall filter can still trigger a finding. Very short tracks, sparse treble, small rate changes and added ultrasonic energy can hide a conversion. DSD uses [a separate source check](dsd-authenticity.md).

## Verification

The Rust tests use Fourier interpolation to create known conversions independently of the detector. For a manual check, resample broadband noise. In the app, remove a previously analyzed track from the list and add the audio file again to measure it with the current detector. In the CLI, use `--force` to refresh an existing JSON report.

```sh
cargo test -p flaccompagnon-core analysis::upsampling
cargo test -p flaccompagnon-core analysis::detections
cargo test -p flaccompagnon-core analysis::analyzer
ffmpeg -n -f lavfi -i 'anoisesrc=sample_rate=44100:amplitude=0.15:duration=5:seed=42' -ar 96000 -c:a pcm_s16le upsampled-fixture.wav
```

## Validation study

The December 2026 campaign took **about 4½ hours** to refine the detector, prepare the test files and validate the changes. This is the cumulative time of the recorded work sessions, rounded to the nearest half hour.

The first comparison started with a local decompilation of the macOS binary of **Lossless Audio Checker 2.0.5 (LAC)** to understand what the reference tool examines. To compare the detectors, we ran the original LAC executable on the same WAV files as the FlacCompagnon CLI. The changes to FlacCompagnon were developed in Rust from spectral measurements and controlled audio transformations. The study and development were assisted by **ChatGPT Astra 6.3**, with reasoning effort set to **Very High**. The original LAC work is described by Lacroix, Prime, Remy and Derrien in [AES paper 9416](https://aes.org/publications/elibrary-page/?id=17972).

The [2015 AES abstract](https://aes.org/publications/elibrary-page/?id=17972) reports a 91.3% success rate for the historical LAC upsampling test on its own music collection. The public abstract gives neither a track list nor a corpus size. The results below come from the separate replay of LAC 2.0.5 on the sources listed in the appendix.

### How the detector evolved

1. **Check coverage first.** The previous detector used a mono mix and started sampling at the beginning of a track. A whole-track grid and per-channel measurements recovered a conversion masked by early silence and another masked by opposite channel polarity. A mixed-bandwidth test gave the same result with its two passages in either order.
2. **Measure the transition against the local treble.** Quiet music exposed the limits of using the strongest part of the spectrum as the reference. Averaging power by channel and then checking the found edge in individual windows took FlacCompagnon from **0/60 to 60/60** detections on the first 12 recordings' controlled conversions. LAC found **60/60**. On a separate set of 16 concerts selected before reading the verdicts, the same Rust detector found **80/80** and LAC **79/80**, with zero alerts on the 16 published tracks for either tool.
3. **Investigate weak ultrasonic residuals.** Quiet piano and acoustic recordings helped distinguish a weak mirrored interpolation image from independent ultrasonic energy. Stereo recordings also motivated checking when two channels share a filter transition despite a local spectral peak or slightly different relative noise readings. Synthetic broadband, filtered and mixed-channel controls tested when those checks should leave the verdict alone. [Development notes](research/upsampling/development/README.md)
4. **Replay the corpus.** The final shared-noise-floor change added one detection on 420 musical conversions. On the SoX doubling of [Dumpstaphunk’s _GPJ solo_](https://archive.org/details/dumpstaphunk2025-06-06.4006.hsm.flac24), the residual measured −40.93 dB and −38.91 dB against the two channels’ local treble. The absolute noise levels were only 0.07 dB apart, and both channels supported the 46.5 kHz transition in all 240 windows. [Final comparison and protocol](research/upsampling/comparison/README.md)

### FlacCompagnon and LAC on the same files

Each of the 84 published recordings supplied five known conversions. SoX doubled the published sample rate directly or returned to it after a 48 kHz or 44.1 kHz intermediate. One variant used FFmpeg for the return from the same 48 kHz intermediate. The two 44.1 kHz variants used 24-bit and dithered 16-bit intermediates. Each pair of tools received the same PCM. We counted FlacCompagnon’s independent `detections.upsampling` flag and LAC’s final `Upsampled` verdict. Files at 48 kHz or below and files that failed to decode were excluded from the comparable controls.

| Corpus                                  | Published tracks | Known conversions flagged by FlacCompagnon | Known conversions flagged by LAC 2.0.5 | Published tracks flagged by FlacCompagnon / LAC |
| --------------------------------------- | ---------------: | -----------------------------------------: | -------------------------------------: | ----------------------------------------------: |
| Initial recordings                      |               12 |                                      60/60 |                                  60/60 |                                           1 / 1 |
| Independent concerts                    |               16 |                                      80/80 |                                  79/80 |                                           0 / 0 |
| Studio and analog transfers             |               17 |                                      83/85 |                                  83/85 |                                           3 / 3 |
| First set with weak ultrasonic content  |               17 |                                      85/85 |                                  85/85 |                                           0 / 0 |
| Second set with weak ultrasonic content |               22 |                                    110/110 |                                108/110 |                                           0 / 1 |
| **Total**                               |           **84** |                       **418/420 (99.52%)** |                   **415/420 (98.81%)** |                                       **4 / 5** |

The two engines agreed on 413 of the flagged conversions. FlacCompagnon alone found five FFmpeg returns from 48 kHz. LAC alone found two direct doublings of tracks by Jason Michael Gearin that it also flagged in their published form. On the overlapping subset of 46 recordings with weak ultrasonic content, each engine found 228 of the 230 conversions.

The conversions establish which files we resampled. The published originals can already contain filters or conversions from an earlier production step, so the four and five alerts on them require individual interpretation. Each set of five conversions shares a recording, and several recordings informed the detector’s design. The percentages describe these test files. The [comparison notes](research/upsampling/comparison/README.md) include all 799 decisions and the separate breakdown by converter.

### Controlled signals

The 123 comparable controls address two questions. An alert is expected on conversions made for the test. On signals generated directly at the final rate, the expected result is no alert, even when a filter leaves little high-frequency energy.

| Measured outcome                                            | FlacCompagnon | LAC 2.0.5 |
| ----------------------------------------------------------- | ------------: | --------: |
| Conversions found in the 260-WAV suite                      |         23/23 |     11/23 |
| Conversions found in the 35 additional controls             |         20/20 |     15/20 |
| **Total conversions found**                                 |     **43/43** | **26/43** |
| Alerts on the 65 other comparable WAVs in the first suite   |          0/65 |     17/65 |
| False alerts on the 15 controls generated at the final rate |          3/15 |     11/15 |
| **Total alerts on the other controls**                      |      **3/80** | **28/80** |

**Reading 0/65.** FlacCompagnon found all 23 conversions in the first suite and left the other 65 files without an alert. Three gently low-pass-filtered native signals in the group specifically test whether limited bandwidth is mistaken for resampling. LAC flagged all three. The group also contains mixed-channel signals and cases that probe duration or container handling. The 17 is the count of alerts across that mixed group.

**For the 15 native controls**, the origin is known. Both tools flagged the three signals with steep native filters. LAC flagged eight more. In these tests, FlacCompagnon detected more conversions and raised fewer false alerts on the native controls. [Group breakdown](research/upsampling/comparison/groups.tsv)

### Analysis time by corpus

| Corpus     |    WAVs |        LAC 2.0.5 | FlacCompagnon 0.12.1 | Time difference relative to LAC |
| ---------- | ------: | ---------------: | -------------------: | ------------------------------: |
| Upsampling |     504 |     3 min 34.9 s |         3 min 22.2 s |                           −5.9% |
| Upscaling  |     388 |     2 min 01.8 s |        26 min 46.7 s |                        +1219.5% |
| **Total**  | **892** | **5 min 36.7 s** |    **30 min 08.9 s** |                     **+437.3%** |

The timer covers the **authenticity scan**, using the same command for both corpora. It includes process startup and WAV reads. Both tools received the same files and analyzed up to six WAVs in parallel. The total is the sum of the two runs on the same M2 Pro Mac with the same binaries, x86-64 LAC under Rosetta 2 and the native arm64 build of FlacCompagnon at `c07b88db`. [Upsampling protocol](research/upsampling/comparison/README.md) · [Upscaling protocol](research/upscaling/comparison/README.md)

On the **Upsampling** corpus, FlacCompagnon finished 12.7 seconds sooner, using 5.9% less time. The 504 WAVs range from 88.2 to 384 kHz and mainly exercise the rate and bit-depth checks. The replay of 72 WAVs in the opposite order took 33.9 s for LAC and 31.6 s for FlacCompagnon. [Per-group timings](research/upsampling/comparison/timings.tsv)

On the **Upscaling** corpus, FlacCompagnon took 13.2 times as long as LAC. The corpus includes 343 WAVs at 44.1 or 48 kHz. These rates also allow FlacCompagnon to search for MP3 and AAC signatures. Of the 388 WAVs, 326 match the original study by checksum. The other 62 follow the same recipe with a fresh draw of dither, shared by both tools. The replay of 60 WAVs in the opposite order took 19.0 s for LAC and 4 min 10.9 s for FlacCompagnon. [Per-group timings](research/upscaling/comparison/timings.tsv) · [Timed WAV fingerprints](research/upscaling/comparison/timed-wavs.tsv)

The Upscaling corpus also has a [comparison with and without MP3 and AAC signature searches](upscaling.md#with-and-without-mp3-and-aac-signature-searches). The total in the table uses the standard Authenticity scan for both corpora.

FlacCompagnon’s **full analysis** also covers loudness, dynamics, true peak, stereo phase, suspected clicks and dropouts, and MD5 integrity for FLAC files containing a signature. The table shows Authenticity mode timings. [Analysis modes](cli.md#choose-the-analyses-to-run)

## Appendix — recording sources

The 84 entries below link to the exact audio files used and to the Internet Archive pages that document their provenance. The [source manifest](research/upsampling/comparison/sources.tsv) records the source files and their checksums.

### Initial recordings

| Recording                                                                                                                             | Source audio                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Mountain Goats — Corsican Mastiff Stride](https://archive.org/details/tmg2023-08-08.akg483.flac24)                                   | [FLAC](https://archive.org/download/tmg2023-08-08.akg483.flac24/TheMountainGoats2023-08-08.flac24.483/TheMountainGoats2023-08-08T13.flac)                                                                                                  |
| [Todd Sheaffer — Happy Song](https://archive.org/details/tsheaffer2020-09-26.grg.aud.km184.flac24)                                    | [FLAC](https://archive.org/download/tsheaffer2020-09-26.grg.aud.km184.flac24/toddsheaffer2020-09-26.grg.aud.km184.flac24_t14.flac)                                                                                                         |
| [The Steepwater Band — Out On Love](https://archive.org/details/tsb2011-08-12.km84i.flac24)                                           | [FLAC](https://archive.org/download/tsb2011-08-12.km84i.flac24/tsb2011-08-12t09.flac)                                                                                                                                                      |
| [TR3 — Hocus Pocus](https://archive.org/details/tr3_2008-03-01.mkh8040.flac24)                                                        | [FLAC](https://archive.org/download/tr3_2008-03-01.mkh8040.flac24/tr3_2008-03-01.mkh8040.t21.flac)                                                                                                                                         |
| [Trout Steak Revival — Track 05](https://archive.org/details/tsr2019-05-18.audflac24)                                                 | [FLAC](https://archive.org/download/tsr2019-05-18.audflac24/tsr2019-05-18t05.flac)                                                                                                                                                         |
| [Umphreys McGee — There's No Crying In Mexico >](https://archive.org/details/um2012-06-30.dpa4011.flac24)                             | [FLAC](https://archive.org/download/um2012-06-30.dpa4011.flac24/um2012-06-30s1t01.flac)                                                                                                                                                    |
| [Umphreys McGee — Le Blitz](https://archive.org/details/um2025-03-05)                                                                 | [FLAC](https://archive.org/download/um2025-03-05/UM20250305.4015gs.4018a/UM20250305.4015gs.4018a.set1%20T01%20-%20Le%20Blitz.flac)                                                                                                         |
| [River Eckert — Painting Pictures](https://archive.org/details/rivereckert2025-12-17)                                                 | [FLAC](https://archive.org/download/rivereckert2025-12-17/rivereckert2025-12-17s2t_03.flac)                                                                                                                                                |
| [Dead On the Tracks — Sunshine Daydream](https://archive.org/details/DOTT2012-08-16.Master.AKG568EBGraceV3SD744T192-24.AudFlac24-192) | [FLAC](https://archive.org/download/DOTT2012-08-16.Master.AKG568EBGraceV3SD744T192-24.AudFlac24-192/Dott8-16-2012mastrakg.13SunshineDaydream.flac)                                                                                         |
| [Kimiko Ishizaka — Aria](https://archive.org/details/OpenGoldbergVariations)                                                          | [FLAC](https://archive.org/download/OpenGoldbergVariations/Kimiko%20Ishizaka%20-%20J.S.%20Bach-%20-Open-%20Goldberg%20Variations%2C%20BWV%20988%20%28Piano%29%20-%2001%20Aria.flac)                                                        |
| [Kimiko Ishizaka — Prelude No. 1 in C major, BWV 846](https://archive.org/details/bach-well-tempered-clavier-book-1)                  | [FLAC](https://archive.org/download/bach-well-tempered-clavier-book-1/Kimiko%20Ishizaka%20-%20Bach-%20Well-Tempered%20Clavier%2C%20Book%201%20-%2001%20Prelude%20No.%201%20in%20C%20major%2C%20BWV%20846.flac)                             |
| [Kimiko Ishizaka — WTC, section 1/4, DPA 4006, main left](https://archive.org/details/master-tracks-the-open-well-tempered-clavier)   | [FLAC](https://archive.org/download/master-tracks-the-open-well-tempered-clavier/Kimiko%20Ishizaka%20-%20Master%20Tracks-%20The%20Open%20Well-Tempered%20Clavier%20-%2001%201-4%20-%20Mic%2001%20%28DPA4006%20%29-%20Main%201%20Left.flac) |

### Independent concerts

| Recording                                                                                                                                            | Source audio                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Blues Traveler — Jam](https://archive.org/details/bt2015-10-10.bsc1.flac24)                                                                         | [FLAC](https://archive.org/download/bt2015-10-10.bsc1.flac24/bt2015-10-10t06.flac)                                                                            |
| [Brave Combo — Somewhere Over the Rainbow](https://archive.org/details/bravecombo2014-04-27.at853.flac24)                                            | [FLAC](https://archive.org/download/bravecombo2014-04-27.at853.flac24/bravecombo2014-04-27t34.flac)                                                           |
| [David Gray — The One I Love](https://archive.org/details/dgray2006-08-06.dpa4026.flac24)                                                            | [FLAC](https://archive.org/download/dgray2006-08-06.dpa4026.flac24/dgray2006-08-06t09.flac)                                                                   |
| [Jackie Greene — Gone Wanderin’](https://archive.org/details/jackiegreene2011-05-07.mk4.flac24)                                                      | [FLAC](https://archive.org/download/jackiegreene2011-05-07.mk4.flac24/jackiegreene2011-05-07s1t04.flac)                                                       |
| [JJ Grey and MOFRO — The Sweetest Thing](https://archive.org/details/JJGreyMofro2018-03-04.mk4.flac24)                                               | [FLAC](https://archive.org/download/JJGreyMofro2018-03-04.mk4.flac24/JjGreyMofro2018-03-04T03.flac)                                                           |
| [HogMaw — Foggy Mountain Breakdown](https://archive.org/details/hogmaw2011-02-19.mk4.NOS.flac24)                                                     | [FLAC](https://archive.org/download/hogmaw2011-02-19.mk4.NOS.flac24/hogmaw2011-02-19s1t10.flac)                                                               |
| [Railroad Earth — Shockenawe Mountain Breakdown](https://archive.org/details/rre2011-02-11.mk41.DINa.flac24)                                         | [FLAC](https://archive.org/download/rre2011-02-11.mk41.DINa.flac24/rre2011-02-11s1t03.flac)                                                                   |
| [Akashic Record — Piste 5](https://archive.org/details/AkashicRecord2007-03-03.MG200.24-96)                                                          | [FLAC](https://archive.org/download/AkashicRecord2007-03-03.MG200.24-96/AkashicRecord2007-03-03_24-96_T05.flac)                                               |
| [Andrew Altman and Friends — Come And Go Moon](https://archive.org/details/aakw2019-02-23.grg.cm3.flac24)                                            | [FLAC](https://archive.org/download/aakw2019-02-23.grg.cm3.flac24/aakw2019-02-23.grg.cm3.flac24_t04.flac)                                                     |
| [Andrew Bird — Left Handed Kisses](https://archive.org/details/abird2019-09-20.flac24)                                                               | [FLAC](https://archive.org/download/abird2019-09-20.flac24/abird20190920s01t10.flac)                                                                          |
| [Assembly of Dust — Cold Coffee](https://archive.org/details/aod2012-12-30.dpa4011.flac24)                                                           | [FLAC](https://archive.org/download/aod2012-12-30.dpa4011.flac24/aod2012-12-30s1t11.flac)                                                                     |
| [56 Hope Road — Disque 1, piste 4](https://archive.org/details/56hr2006-10-19.adktl.flac24)                                                          | [FLAC](https://archive.org/download/56hr2006-10-19.adktl.flac24/56hr2006-10-19d01t04.flac)                                                                    |
| [311 — Rub A Dub](https://archive.org/details/311-2007-07-20.4023.flac24)                                                                            | [FLAC](https://archive.org/download/311-2007-07-20.4023.flac24/311-2007-07-20t13.flac)                                                                        |
| [Furthur — Mama Tried](https://archive.org/details/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192)                             | [FLAC](https://archive.org/download/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192/Fur2012-04-07s104MamaTried-.flac)                    |
| [New Riders of the Purple Sage — Whatcha Gonna Do](https://archive.org/details/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192) | [FLAC](https://archive.org/download/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192/Nrps2011-9-15.scheopsmasters1.07WhatchaGonnaDo.flac) |
| [God Street Wine — One And One](https://archive.org/details/gsw2025-03-15.cmc6.mk4.flac24)                                                           | [FLAC](https://archive.org/download/gsw2025-03-15.cmc6.mk4.flac24/gsw2025-03-15t13.flac)                                                                      |

### Studio and analog transfers

| Recording                                                                                                                                                  | Source audio                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Bob Weir Band — I’ll Be Doggone](https://archive.org/details/bw1978-02-17.155343.ecm.gans.miller.sirmick.flac24)                                          | [FLAC](https://archive.org/download/bw1978-02-17.155343.ecm.gans.miller.sirmick.flac24/bwb1978-02-17early-t12.flac)                                                                                                  |
| [Go Ahead — Hey Pocky A-Way](https://archive.org/details/GoAhead1986-10-04.fob-sony-stereomic.domanico.miksis.180493.flac2496)                             | [FLAC](https://archive.org/download/GoAhead1986-10-04.fob-sony-stereomic.domanico.miksis.180493.flac2496/s1t09%20-%20Hey%20Pocky%20Way.flac)                                                                         |
| [The Radiators — Screw Loose](https://archive.org/details/radiators1996-08-28.sbd.flac24)                                                                  | [FLAC](https://archive.org/download/radiators1996-08-28.sbd.flac24/radiators1996-08-28t08.flac)                                                                                                                      |
| [Uncle Sammy — Reggae Later](https://archive.org/details/us1998-07-10.sbd.flac24)                                                                          | [FLAC](https://archive.org/download/us1998-07-10.sbd.flac24/02%20Reggae%20Later.flac)                                                                                                                                |
| [Los Lobos — Ay te dejo en San Antonio](https://archive.org/details/LosLobos1992-09-12.WXRT-FM.10.5InchR2RMaster.flac2496)                                 | [FLAC](https://archive.org/download/LosLobos1992-09-12.WXRT-FM.10.5InchR2RMaster.flac2496/Track_07.flac)                                                                                                             |
| [Dana Monteith and Iowa80 — Let the Train Blow the Whistle](https://archive.org/details/iowa802004-09-19.mk21.cmc6.v3.flac24)                              | [FLAC](https://archive.org/download/iowa802004-09-19.mk21.cmc6.v3.flac24/iowa80.2004-09-19t12.flac)                                                                                                                  |
| [Jason Michael Gearin — Last Speech (Clean Master II)](https://archive.org/details/barmecidal-feast-service-a-la-francaise-c-2025-by-jason-michael-gearin) | [WAV](https://archive.org/download/barmecidal-feast-service-a-la-francaise-c-2025-by-jason-michael-gearin/Last%20Speech%20%28Clean%20Master%20II%29.wav)                                                             |
| [Jason Michael Gearin — Hear You (Clean Master)](https://archive.org/details/barmecidal-feast-service-a-la-francaise-c-2025-by-jason-michael-gearin)       | [WAV](https://archive.org/download/barmecidal-feast-service-a-la-francaise-c-2025-by-jason-michael-gearin/Hear%20You%20%28Clean%20Master%29.wav)                                                                     |
| [Kimiko Ishizaka — Variatio 23, BWV 988](https://archive.org/details/OpenGoldbergVariations)                                                               | [FLAC](https://archive.org/download/OpenGoldbergVariations/Kimiko%20Ishizaka%20-%20J.S.%20Bach-%20-Open-%20Goldberg%20Variations%2C%20BWV%20988%20%28Piano%29%20-%2024%20Variatio%2023%20a%202%20Clav..flac)         |
| [Kimiko Ishizaka — Variatio 14, BWV 988](https://archive.org/details/OpenGoldbergVariations)                                                               | [FLAC](https://archive.org/download/OpenGoldbergVariations/Kimiko%20Ishizaka%20-%20J.S.%20Bach-%20-Open-%20Goldberg%20Variations%2C%20BWV%20988%20%28Piano%29%20-%2015%20Variatio%2014%20a%202%20Clav..flac)         |
| [Kimiko Ishizaka — Fugue nº 18, BWV 863](https://archive.org/details/bach-well-tempered-clavier-book-1)                                                    | [FLAC](https://archive.org/download/bach-well-tempered-clavier-book-1/Kimiko%20Ishizaka%20-%20Bach-%20Well-Tempered%20Clavier%2C%20Book%201%20-%2036%20Fugue%20No.%2018%20in%20G-sharp%20minor%2C%20BWV%20863.flac)  |
| [Kimiko Ishizaka — Prélude nº 22, BWV 867](https://archive.org/details/bach-well-tempered-clavier-book-1)                                                  | [FLAC](https://archive.org/download/bach-well-tempered-clavier-book-1/Kimiko%20Ishizaka%20-%20Bach-%20Well-Tempered%20Clavier%2C%20Book%201%20-%2043%20Prelude%20No.%2022%20in%20B-flat%20minor%2C%20BWV%20867.flac) |
| [Dexter Grove — By Morning](https://archive.org/details/DexterGrove2002-05-19)                                                                             | [WAV](https://archive.org/download/DexterGrove2002-05-19/03%29%20By%20Morning.wav)                                                                                                                                   |
| [Ekoostik Hookah — Thief](https://archive.org/details/eh2002-05-12.-jamnation)                                                                             | [WAV](https://archive.org/download/eh2002-05-12.-jamnation/02%29%20Thief.wav)                                                                                                                                        |
| [Barry Zweig — Desert Dance (Desert Vision, Attempt 2)](https://archive.org/details/r32barryzweigdesertvision2)                                            | [WAV](https://archive.org/download/r32barryzweigdesertvision2/R32-BarryZweig%231_DesertDance%28attempt2%29.wav)                                                                                                      |
| [Max Creek — Back Porch Boogie Blues](https://archive.org/details/mc1978-10-07.MichelleMorinCollection)                                                    | [FLAC](https://archive.org/download/mc1978-10-07.MichelleMorinCollection/26%20Back%20Porch%20Boogie%20Blues.flac)                                                                                                    |
| [Robert Hunter — Mr. Charlie](https://archive.org/details/rh1979-09-23.150643.4track.lee.smith.bershaw.sirmick.flac24)                                     | [FLAC](https://archive.org/download/rh1979-09-23.150643.4track.lee.smith.bershaw.sirmick.flac24/rh1979-09-23early-t04.flac)                                                                                          |

### First set with weak ultrasonic content

| Recording                                                                                                                                     | Source audio                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [Holly Bowling — Terrapin Station](https://archive.org/details/hb2017-02-09)                                                                  | [FLAC](https://archive.org/download/hb2017-02-09/hb20170209_14_Terrapin_Station.flac)                                                |
| [American Babies — Swimming At Night](https://archive.org/details/ababies2013-01-25.tlm170.flac24)                                            | [FLAC](https://archive.org/download/ababies2013-01-25.tlm170.flac24/ababies2013-01-25t08.flac)                                       |
| [Blitzen Trapper — God And Suicide](https://archive.org/details/blitzentrapper2011-10-26.tlm170.flac24)                                       | [FLAC](https://archive.org/download/blitzentrapper2011-10-26.tlm170.flac24/blitzentrapper2011-10-26t14.flac)                         |
| [Cowboy Junkies — Stranger Here](https://archive.org/details/cj2012-08-06.tlm170.flac24)                                                      | [FLAC](https://archive.org/download/cj2012-08-06.tlm170.flac24/cj2012-08-06s1t08.flac)                                               |
| [Dan Bern — Fishin' With Your Grandpa](https://archive.org/details/danbern2010-06-19.flac24)                                                  | [FLAC](https://archive.org/download/danbern2010-06-19.flac24/danbern2010-06-19t05.flac)                                              |
| [Cracker — Might Makes Right](https://archive.org/details/Cracker2007-04-28.24bit-96kHz)                                                      | [FLAC](https://archive.org/download/Cracker2007-04-28.24bit-96kHz/CrackerDuo2007-04-28_MG200_24-96T05.flac)                          |
| [Kenny Roby — Squirrel Song](https://archive.org/details/kennyroby2021-07-10.cmc65xt.sbd.matrix.flac24)                                       | [FLAC](https://archive.org/download/kennyroby2021-07-10.cmc65xt.sbd.matrix.flac24/kennyroby2021-07-10.cmc65xt.sbd.matrix-t02.flac)   |
| [Dispatch — Bang Bang](https://archive.org/details/dispatch2014-08-03.tlm170.flac24)                                                          | [FLAC](https://archive.org/download/dispatch2014-08-03.tlm170.flac24/dispatch2014-08-03t10.flac)                                     |
| [Ryan Montbleau — Songbird](https://archive.org/details/ryanmontbleau2010-09-05.tlm170.flac24)                                                | [FLAC](https://archive.org/download/ryanmontbleau2010-09-05.tlm170.flac24/ryanmontbleau2010-09-05s2t02.flac)                         |
| [Avon Chang — Bach – Cello Suite No. 6, piano](https://archive.org/details/PCMD1_piano_1119006_Bach_Cello_Suite_6_D_Major_120127_front_right) | [WAV](https://archive.org/download/PCMD1_piano_1119006_Bach_Cello_Suite_6_D_Major_120127_front_right/12012709_front_right_cello.WAV) |
| [Carbon Leaf — Gloryland](https://archive.org/details/cl2005-03-01.flac24)                                                                    | [FLAC](https://archive.org/download/cl2005-03-01.flac24/cl2005-03-01t08.flac)                                                        |
| [Béla Fleck and the Flecktones — Come Together](https://archive.org/details/bfft2007-03-09.mk21.nbox.eq.flac24)                               | [FLAC](https://archive.org/download/bfft2007-03-09.mk21.nbox.eq.flac24/bfft2007-03-09t09.flac)                                       |
| [Arthur Lee Land — In The Perfect Groove](https://archive.org/details/ArthurLeeLand2015-07-14.akg483.flac24)                                  | [FLAC](https://archive.org/download/ArthurLeeLand2015-07-14.akg483.flac24/ArthurLeeland2015-07-14T01.flac)                           |
| [Beg Steal or Borrow — J.D.'s Farewell](https://archive.org/details/begstealborrow2024-08-25.audmtx.hsm.flac24)                               | [FLAC](https://archive.org/download/begstealborrow2024-08-25.audmtx.hsm.flac24/begstealborrow24-08-25t-08.flac)                      |
| [Chicago Farmer — Homeaid](https://archive.org/details/cf2023-05-28.akg483.flac24)                                                            | [FLAC](https://archive.org/download/cf2023-05-28.akg483.flac24/ChicagoFarmer2023-05-28.flac24.483/ChicagoFarmer2023-05-28T01.flac)   |
| [Andreas Kapsalis & Goran Ivanovic Guitar Duo — Chi Mai](https://archive.org/details/akgiduo2012-01-26.mk4v.nos.flac24)                       | [FLAC](https://archive.org/download/akgiduo2012-01-26.mk4v.nos.flac24/akgiduo2012-01-26s2t04.flac)                                   |
| [Blue Merle — Disc 2, track 05](https://archive.org/details/bluemerle2005-05-26akgmod.flac24)                                                 | [FLAC](https://archive.org/download/bluemerle2005-05-26akgmod.flac24/bluemerle2005-05-26akgmodd2t05.flac)                            |

### Second set with weak ultrasonic content

| Recording                                                                                                              | Source audio                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [Benevento/Russo — Walking, Running, Viking](https://archive.org/details/Duo2006-12-06.MG200.24-96)                    | [FLAC](https://archive.org/download/Duo2006-12-06.MG200.24-96/DUO2006-12-06_24-96_D1T01.flac)                                         |
| [Howie Day — Numbness For Sound](https://archive.org/details/hday2011-07-12.dpa4023.flac24)                            | [FLAC](https://archive.org/download/hday2011-07-12.dpa4023.flac24/hday2011-07-12t17.flac)                                             |
| [Leftover Salmon — Midnight Run](https://archive.org/details/los2023-06-25.akg483.flac24)                              | [FLAC](https://archive.org/download/los2023-06-25.akg483.flac24/LeftoverSalmon2023-06-25.flac24.483/LeftoverSalmon2023-06-25T03.flac) |
| [Sam Grisman Project — Old In The Way](https://archive.org/details/SGP2025-01-24.dpa4023)                              | [FLAC](https://archive.org/download/SGP2025-01-24.dpa4023/grismanherman2025-01-24.dpa4023.mixpre6iis02t13.flac)                       |
| [Tedeschi Trucks Band — 15. Beck's Bolero](https://archive.org/details/ttb23-07-01.audmtx.hsm.flac24)                  | [FLAC](https://archive.org/download/ttb23-07-01.audmtx.hsm.flac24/ttb23-07-01t-15.flac)                                               |
| [7 Walkers — Sue From Bogalusa](https://archive.org/details/7walkers2010-12-19.tlm170.flac24)                          | [FLAC](https://archive.org/download/7walkers2010-12-19.tlm170.flac24/7walkers2010-12-19s1t03.flac)                                    |
| [BALTHVS — Johanna's Dream](https://archive.org/details/balthvs2025-10-13.mbhombc410.v3optical.flac24)                 | [FLAC](https://archive.org/download/balthvs2025-10-13.mbhombc410.v3optical.flac24/balthvs2025-10-13s01t05.flac)                       |
| [Circles Around The Sun — Landline Memories](https://archive.org/details/cats2021-05-07.mg20.flac24)                   | [FLAC](https://archive.org/download/cats2021-05-07.mg20.flac24/cats2021-05-07tr06.flac)                                               |
| [Colonels of Truth — If I Lose](https://archive.org/details/ColonelsOfTruth2015-08-11.akg483.flac24)                   | [FLAC](https://archive.org/download/ColonelsOfTruth2015-08-11.akg483.flac24/ColonelsOfTruth2015-08-11T04.flac)                        |
| [Drive-By Truckers — Feb 14](https://archive.org/details/dbt2005-11-17.flac24)                                         | [FLAC](https://archive.org/download/dbt2005-11-17.flac24/dbt2005-11-17t14.flac)                                                       |
| [Del McCoury Band — Cotton Eyed Joe](https://archive.org/details/del2011-07-16.tlm170.flac24)                          | [FLAC](https://archive.org/download/del2011-07-16.tlm170.flac24/del2011-07-16t12.flac)                                                |
| [Dumpstaphunk — 7. GPJ solo ->](https://archive.org/details/dumpstaphunk2025-06-06.4006.hsm.flac24)                    | [FLAC](https://archive.org/download/dumpstaphunk2025-06-06.4006.hsm.flac24/dumpstaphunk25-06-06t-07.flac)                             |
| [Greensky Bluegrass — Salty Dog Blues](https://archive.org/details/gsbg2018-11-23.mk4.flac24)                          | [FLAC](https://archive.org/download/gsbg2018-11-23.mk4.flac24/gsbg2018-11-23mk4t07.flac)                                              |
| [Hayes Carll — Wild As A Turkey](https://archive.org/details/hcarll2008-12-28.mk4v.flac24)                             | [FLAC](https://archive.org/download/hcarll2008-12-28.mk4v.flac24/hcarll2008-12-28d2t03.flac)                                          |
| [My Morning Jacket — Two Halves](https://archive.org/details/mmj2008-06-20.dpa4023.flac24)                             | [FLAC](https://archive.org/download/mmj2008-06-20.dpa4023.flac24/mmj2008-06-20t13.flac)                                               |
| [Grand Theft Bus — Fifo >](https://archive.org/details/gtb2007-09-14.at3035s.flac24)                                   | [FLAC](https://archive.org/download/gtb2007-09-14.at3035s.flac24/gtb2007-09-14t10.flac)                                               |
| [John "Papa" Gros — Sea Cruise \[Huey Smith\]](https://archive.org/details/johngros2015-01-08.mk5.flac24)              | [FLAC](https://archive.org/download/johngros2015-01-08.mk5.flac24/johngros2015-01-08.mk5-t03.flac)                                    |
| [phoffman — Them Changes>](https://archive.org/details/phab4_2017-04-05.24bit.aud)                                     | [FLAC](https://archive.org/download/phab4_2017-04-05.24bit.aud/phab4_2017-04-05_set2_24bit_t11.flac)                                  |
| [Michael Franti and Spearhead — Rude Boys Back In Town](https://archive.org/details/spearhead2011-06-04.tlm170.flac24) | [FLAC](https://archive.org/download/spearhead2011-06-04.tlm170.flac24/spearhead2011-06-04t03.flac)                                    |
| [Strangefolk — Chasing Away](https://archive.org/details/strangefolk2013-03-23.tlm170.flac24)                          | [FLAC](https://archive.org/download/strangefolk2013-03-23.tlm170.flac24/strangefolk2013-03-23t08.flac)                                |
| [Zach Deputy — Why Oh Why](https://archive.org/details/zachdeputy2012-06-02.tlm170.flac24)                             | [FLAC](https://archive.org/download/zachdeputy2012-06-02.tlm170.flac24/zachdeputy2012-06-02t06.flac)                                  |
| [Left Coast Country — On My Way](https://archive.org/details/LCC2014-03-22.SonyPCM-D50_24x96)                          | [FLAC](https://archive.org/download/LCC2014-03-22.SonyPCM-D50_24x96/LCC2014-03-22-PCMD50-96x24d1t06.flac)                             |
