# Integer bit-depth detection

The app gives a binary Upscaled flag. A negative flag means that neither of the signatures below was established; it is not a certificate of recording history. Detection results are binary. Unavailable checks are explained in the detection detail; file read failures remain explicit errors.

## Exact unused bits

Every decoded integer sample, on every channel and through the end of the file, contributes to a bitwise OR. Trailing zero bits identify unused precision exactly. For example, widening 16-bit PCM to 24 bits by multiplication by 256 leaves eight zero low bits. Negative samples are handled as two's-complement integers.

**Digital silence** means every sample on every channel is zero throughout a nonempty track. The declared depth stays visible. **Real bits** shows a dash, and exports leave the effective and occupied depths empty. Silence alone gives no evidence of upscaling or Hi-Res quality. An empty or damaged stream remains a decoding error.

Once decoding confirms digital silence on all channels, FlacCompagnon skips the second decode and AAC/MP3 signature search. The lattice score remains empty. A silent channel or a silent introduction alone never triggers this shortcut. Requested integrity checks still run.

The detector checks exact signed integers through 32 bits. For integer APE and lossless integer WavPack, the shared decoder scales integer codes by a power of two in 64-bit floating point. FlacCompagnon reverses that scaling exactly, checks the range and verifies that every code is integral before the signal is reduced to 32-bit float for the spectrum. WavPack storage padding is excluded from the declared precision. A floating-point source has no effective integer depth measurement.

## A grid surviving low-level export noise

An export can add a small residual to a widened signal. Then the OR correctly reports all occupied bits, including that residual, but misses the lower-depth grid. For a candidate step `S = 2^(declared_bits - candidate_bits)`, the second check measures the distance to the nearest multiple of S using integer arithmetic.

Requirements are deliberately conservative:

- Candidate source widths are at least 8 bits; the gap is at least 6 bits.
- The narrow test requires every sample to fall within `S/16` of the grid. Only a 16-bit grid in 24-bit PCM has an additional test for shaped dither.
- At least three disjoint windows of 4096 samples per nonzero channel must each span at least 64 grid steps and populate at least 32 of the 64 coarse-code residues. Few-level signals, DC plus tiny noise, tiny signals, sparse impulses, and silence cannot supply this evidence.
- Each channel is measured separately; the file takes the largest required depth. A native channel cannot be outvoted by padded or silent channels.
- All samples are checked even after enough rich windows have been found.

These are engineering thresholds, not published confidence levels. The radius is far smaller than half a grid step: with a 16-bit grid in 24-bit PCM, residues accepted by the narrow test cover only 33 of 256 possible integers. Real music is not independent uniform noise, so this ratio is not a false-positive probability.

The supplied Audacity export contains 16,558,080 samples. Independent FFmpeg PCM measurement found a residual between -10 and +10 destination LSB, RMS 2.050271, around a 16-bit grid spanning 64,972 distinct codes. All 24 bits are occupied. 142 samples exceed +/-8, which is why a strict eight-LSB bound would miss it. The chosen +/-16 bound covers this file; the unit/integration corpus tests both positive constructions and counterexamples rather than using this file alone.

The app displays this result as `≈16-bit`, keeps exact occupied depth in `bit_depth_evidence.stored_bits`, and explains the residual in the detection detail. Saved JSON retains both values. CSV exports also keep `bit_depth_method` and `stored_bits`, so estimated depth can be distinguished without changing the numeric `real_bit_depth` column. Old JSON reports without the new evidence field still load.

## Shaped 16-to-24-bit exports

When the narrow test fails, the detector examines the signed residual from the nearest multiple of 256. All distances below use the least significant bit (LSB) of 24-bit PCM. The extra test needs 16 varied windows of 4,096 samples per active channel. Only values within ±16 contribute to the grid diversity check. Fully silent windows never increase the exception allowance.

The following engineering limits come from SoX exports of known 16-bit sources and deliberately mixed signals. Every frequency limit on the number of excursions uses the number of samples in varied windows as its denominator.

- F-weighted exports showed about 30 excursions per million. The sparse case allows up to one per 10,000, no more than 12 per window or eight in succession, and a maximum distance of 32.
- Shibata produced about 4.1% excursions at 44.1 kHz and 0.35% at 48 kHz on reference tones. The denser case accepts 0.1% to 6.25%, at most 512 per window or 64 in succession, with a maximum distance of 48.
- In both cases each sign of in-band residual must account for at least 5% of the support. The sum of adjacent products divided by total residual energy must lie between −0.97 and −0.80. The reference exports measured about −0.94 to −0.89.
- A four-sample weighted mean with weights 1, 3, 3, 1 divided by eight must stay below one LSB in absolute value. This catches isolated pulses and quiet tails even across window boundaries. A full-scale sample invalidates the means containing it. At most one sample per thousand may reach either rail.
- Very high tones can cancel in that mean. A spectral check starts a 4,096-sample block once a residual exceeds four units. One bin carrying more than 60% of a local 32-bin band's power vetoes the additional test. The last band includes the Nyquist endpoint. Partial blocks still undergo the time-domain tests.

The [reference fixtures](../core/tests/fixtures/upscaling/README.md) contain generated noise only. The [validation study](#validation-study) compares the rules on complete tracks and deliberately mixed signals.

## Limits and rejected approaches

An intentionally generated grid-like signal, or 16-bit-grid music mixed with a genuine signal weaker than the accepted residual, can be indistinguishable from an export with dither. Hence the grid result is an estimate, not an assertion that the residual must be dither. Stronger noise, gain changes, resampling, or other processing can erase the grid and lead to a negative result.

Do not infer source bit depth from a -98 dBFS noise floor. The familiar `6.02*N + 1.76 dB` equation describes an ideal quantizer driven by a full-scale sine wave under specific noise/bandwidth assumptions. Acoustic noise, gain, dither, FFT bandwidth, and window normalization defeat a universal threshold. A noisy native 24-bit recording is not thereby upscaled. A low spectral floor also does not certify a native master. Stopping after 100,000 samples could mistake a padded introduction for the whole track.

## Sources and reproducibility

The table shows how the current detector interprets the two supplied examples. The silence case also has dedicated WAV and FLAC regression tests.

| Supplied file                         | Declared | Effective           | Exact occupied bits | Upscaled |
| ------------------------------------- | -------- | ------------------- | ------------------- | -------- |
| `test_upscaled.flac`                  | 24       | approximately 16    | 24                  | yes      |
| `11 You Can Make Your Own Music.flac` | 16       | — (Digital silence) | —                   | no       |

The cases illustrate behavior on these files. When an older JSON report explicitly identifies digital silence in its upscaling explanation, loading it restores the neutral verdict. A reported depth of one bit alone is insufficient to identify silence.

The supplied 13-track No More Tears album (24-bit / 96 kHz) was also checked through the complete file-analysis pipeline. Every track reports 24 effective bits, Clean, no detection flags, and no read error. Reports with unsupported detection statuses require reanalysis.

- [FLAC specification, RFC 9639, wasted bits](https://www.rfc-editor.org/rfc/rfc9639.html#section-9.2.2): exact low-bit padding and restoration; FLAC supports 4–32 bits.
- [Audacity Dither manual](https://manual.audacityteam.org/man/dither.html): float processing and export dither. Its illustrative +/-3 figure does not bound the supplied shaped export, measured at +/-10.
- [Analog Devices: data-converter noise budget](https://www.analog.com/en/resources/technical-articles/selecting-the-best-data-converter-for-a-given-noise-budget-part-3.html): conditions behind SNR and ENOB, distinct from storage width.
- [Lipshitz, Wannamaker and Vanderkooy, Quantization and Dither: A Theoretical Survey (1992)](https://hajim.rochester.edu/ece/sites/zduan/teaching/ece472/reading/Lipshitz_1992.pdf): dither properties and their statistical assumptions.

Implementation is derived from integer arithmetic and these principles, not another detector's source. Run `cargo test -p flaccompagnon-core --offline` for the synthetic regression corpus, and the following read-only probe for a real file:

```sh
cargo run --release -p flaccompagnon-core --example bitdepth -- /path/to/track.flac
```

## Validation study

The December 2026 campaign took **about 2½ hours** to refine the detector, test shaped dither and digital silence, and compare the results with LAC. This is the cumulative time of the recorded work sessions, rounded to the nearest half hour.

FlacCompagnon found the 16-bit grid in all **105 known full-track conversions**, up from 46 with the previous rule. It issued no alerts on **59 originals that use all 24 bits**. These figures describe the files tested. Several exports share a source recording.

### How we tested the detector

The [upsampling study](upsampling.md#validation-study) describes the initial local decompilation of **Lossless Audio Checker 2.0.5** (LAC) for macOS and credits **ChatGPT Astra 6.3** with reasoning effort set to **Very High**. For bit depth, we derived our own thresholds from known conversions and deliberately edited signals. We ran the original LAC program on the same WAV files as the Rust calculation.

1. **Move from excerpts to full tracks.** Allowing four exceptions per channel recovered 4 of 16 three-second F-weighted excerpts and none at twelve seconds. On Opeth’s _In Mist She Was Standing_, just two left-channel samples caused the strict test to miss a Low Shibata conversion lasting over fourteen minutes.
2. **Measure exceptions against varied audio.** Prototype B counted excursions relative to the number of samples in varied windows and checked whether the noise alternated. This recovered the F-weighted exports. Shibata produced more frequent excursions and required a second range.
3. **Protect short passages.** Two pulses and two 64-sample endings escaped the prototype’s track-wide averages. The local check now rejects all four depth estimates. The spectral check also guards against sustained high tones.

### Known 16-to-24-bit conversions

Each cell counts **Upscaled** alerts. An alert is desirable here. **Initial** is the previous FlacCompagnon rule, **B** the statistical prototype and **Current** the published calculation. LAC returns one overall verdict. We count only _Upscaled_, excluding labels such as _Transcoded_ or _Upsampled_.

| SoX export          |        LAC |    Initial |          B |     Current |
| ------------------- | ---------: | ---------: | ---------: | ----------: |
| Exact widening      |      16/16 |      16/16 |      16/16 |       16/16 |
| Triangular (TPDF)   |       0/16 |      16/16 |      16/16 |       16/16 |
| Low Shibata         |       0/16 |      14/16 |      16/16 |       16/16 |
| F-weighted          |       0/24 |       0/24 |      24/24 |       24/24 |
| Shibata at 44.1 kHz |       0/24 |       0/24 |       0/24 |       24/24 |
| Shibata at 48 kHz   |        0/9 |        0/9 |        0/9 |         9/9 |
| **Total**           | **16/105** | **46/105** | **72/105** | **105/105** |

The first 96 exports came from 24 tracks at 44.1 kHz. For the other nine at 48 kHz, we prepared two versions of each recording using the same gain and Shibata profile. Only the version reduced to 16 bits before export triggered an alert. The nine copies retaining 24-bit precision appear below. This brings the detection count for the standard Shibata profile to **33 out of 33**.

### Originals and control signals

Here **zero is the desired result**. It means the tool raised no bit-depth alert. Occupying all 24 bits does not establish a master’s history. Documented concert recordings and paired trials complement the commercial releases.

| Controls                                                           |      LAC |  Initial |        B |  Current |
| ------------------------------------------------------------------ | -------: | -------: | -------: | -------: |
| Album tracks using all 24 bits                                     |     0/43 |     0/43 |     0/43 |     0/43 |
| 24-bit concert recordings                                          |     0/16 |     0/16 |     0/16 |     0/16 |
| **Subtotal of originals using all 24 bits**                        | **0/59** | **0/59** | **0/59** | **0/59** |
| Shibata at 48 kHz retaining 24 bits                                |      0/9 |      0/9 |      0/9 |      0/9 |
| Control signals including mixed channel depths and partial silence |     0/13 |     0/13 |     0/13 |     0/13 |
| **Total**                                                          | **0/81** | **0/81** | **0/81** | **0/81** |

One of the 60 originals labelled 24-bit belongs in a separate category. On Rob Zombie’s _The Triumph of King Freak_, the bottom eight bits are zero throughout both channels. All four calculations correctly flag this track, accounting for **one alert across 60 originals**.

### Limits and digital silence

Of 176 deliberate edits with added content worth preserving, B flagged 52. The current detector flags **3 of 176**, compared with zero for LAC and the initial rule. The last one or two samples of the right channel had been replaced with +1, the smallest positive sample. In five additional music mixtures, the quietest addition remained inside the original tolerance. All three FlacCompagnon versions flagged it and LAC flagged none. **Keep the original file** even when the estimated depth is ≈16 bits.

The 388 distinct WAVs also include 14 half-level repeats after clipping warnings and six reference tones. The current detector identified all 20 conversions. Duplicates and ten exploratory FFmpeg trials are excluded. The dither results apply to the tested SoX profiles.

We separately tested three all-zero WAVs at 16, 24 and 32 bits. LAC and the previous FlacCompagnon release flagged all three as _Upscaled_. FlacCompagnon now reports **Digital silence** for all three. Without a signal, effective precision is unknown.

[Development notes](research/upscaling/development/README.md) · [Procedure and limits](research/upscaling/comparison/README.md) · [388 results and fingerprints](research/upscaling/comparison/results.tsv) · [Group totals](research/upscaling/comparison/groups.tsv) · [Digital silence](research/upscaling/comparison/silence.tsv)

### Analysis time

On the 388 Upscaling WAVs, the authenticity scan took **2 min 01.8 s with LAC** and **26 min 46.7 s with FlacCompagnon**. Both tools analyzed the same files, up to six in parallel. The [comparison across both corpora](upsampling.md#analysis-time-by-corpus) also gives the Upsampling times and the total for 892 WAVs. [Per-group timings](research/upscaling/comparison/timings.tsv)

#### With and without MP3 and AAC signature searches

A WAV or FLAC file can come from an MP3 or AAC source. FlacCompagnon looks for statistical traces of the rounding these codecs leave in the signal. This search informs the transcoding verdict and runs alongside the sample-rate and effective-depth checks. [Transcoding detection](transcoding.md)

| Upscaling corpus timing                                            |    LAC 2.0.5 | FlacCompagnon 0.12.1 |
| ------------------------------------------------------------------ | -----------: | -------------------: |
| Standard authenticity scan, 388 WAVs                               | 2 min 01.8 s |        26 min 46.7 s |
| Second run, 388 WAVs, MP3 and AAC search disabled in FlacCompagnon | 1 min 54.3 s |           **26.9 s** |

The variant was built specifically for the benchmark. It skips only the MP3 and AAC search and its second audio read. The upsampling and bit-depth checks still run and produce their normal findings. LAC ran its standard command in both passes. Its executable shows only `LAC WaveFile` as usage and can still return a _Transcoded_ verdict. The second row therefore measures the cost of the search in FlacCompagnon and compares tools running different sets of checks.

On **280 byte-identical WAVs** in the same 47 groups, FlacCompagnon went from **20 min 34.2 s to 18.8 s**, using **98.5% less time**. The other groups include 62 WAVs recreated with a fresh draw of dither. Both tools still received identical inputs during the second run. Cross-checks on 18 WAVs with the same test executable confirmed the rate and bit-depth findings in both modes. [Timing without codec search](research/upscaling/comparison/timings-without-codec.tsv) · [WAV fingerprints](research/upscaling/comparison/timed-wavs-without-codec.tsv) · [Protocol](research/upscaling/comparison/README.md)

## Appendix – Recordings tested

The [84-source catalogue](research/upscaling/comparison/sources.tsv) lists declared bit depth, sample rate and SHA-256 for each input. For the 16 concert recordings, the first column links to the recording notes and the second to the tested FLAC.

| Concert and track                                                                                                                                    | Source file                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Akashic Record · Track 5](https://archive.org/details/AkashicRecord2007-03-03.MG200.24-96)                                                          | [FLAC · 96 kHz](https://archive.org/download/AkashicRecord2007-03-03.MG200.24-96/AkashicRecord2007-03-03_24-96_T05.flac)                                                |
| [Andrew Altman and Friends · Come And Go Moon](https://archive.org/details/aakw2019-02-23.grg.cm3.flac24)                                            | [FLAC · 96 kHz](https://archive.org/download/aakw2019-02-23.grg.cm3.flac24/aakw2019-02-23.grg.cm3.flac24_t04.flac)                                                      |
| [Andrew Bird · Left Handed Kisses](https://archive.org/details/abird2019-09-20.flac24)                                                               | [FLAC · 96 kHz](https://archive.org/download/abird2019-09-20.flac24/abird20190920s01t10.flac)                                                                           |
| [Blues Traveler · Jam](https://archive.org/details/bt2015-10-10.bsc1.flac24)                                                                         | [FLAC · 88.2 kHz](https://archive.org/download/bt2015-10-10.bsc1.flac24/bt2015-10-10t06.flac)                                                                           |
| [Brave Combo · Somewhere Over the Rainbow](https://archive.org/details/bravecombo2014-04-27.at853.flac24)                                            | [FLAC · 88.2 kHz](https://archive.org/download/bravecombo2014-04-27.at853.flac24/bravecombo2014-04-27t34.flac)                                                          |
| [Assembly of Dust · Cold Coffee](https://archive.org/details/aod2012-12-30.dpa4011.flac24)                                                           | [FLAC · 96 kHz](https://archive.org/download/aod2012-12-30.dpa4011.flac24/aod2012-12-30s1t11.flac)                                                                      |
| [Furthur · Mama Tried](https://archive.org/details/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192)                             | [FLAC · 192 kHz](https://archive.org/download/FURTHER2012-04-07.AKGC33GracV3anoutSD744T24-192.8thRwCenAudFlac24192/Fur2012-04-07s104MamaTried-.flac)                    |
| [David Gray · The One I Love](https://archive.org/details/dgray2006-08-06.dpa4026.flac24)                                                            | [FLAC · 88.2 kHz](https://archive.org/download/dgray2006-08-06.dpa4026.flac24/dgray2006-08-06t09.flac)                                                                  |
| [Jackie Greene · Gone Wanderin’](https://archive.org/details/jackiegreene2011-05-07.mk4.flac24)                                                      | [FLAC · 88.2 kHz](https://archive.org/download/jackiegreene2011-05-07.mk4.flac24/jackiegreene2011-05-07s1t04.flac)                                                      |
| [JJ Grey and MOFRO · The Sweetest Thing](https://archive.org/details/JJGreyMofro2018-03-04.mk4.flac24)                                               | [FLAC · 88.2 kHz](https://archive.org/download/JJGreyMofro2018-03-04.mk4.flac24/JjGreyMofro2018-03-04T03.flac)                                                          |
| [HogMaw · Foggy Mountain Breakdown](https://archive.org/details/hogmaw2011-02-19.mk4.NOS.flac24)                                                     | [FLAC · 88.2 kHz](https://archive.org/download/hogmaw2011-02-19.mk4.NOS.flac24/hogmaw2011-02-19s1t10.flac)                                                              |
| [56 Hope Road · Disc 1, track 4](https://archive.org/details/56hr2006-10-19.adktl.flac24)                                                            | [FLAC · 96 kHz](https://archive.org/download/56hr2006-10-19.adktl.flac24/56hr2006-10-19d01t04.flac)                                                                     |
| [Railroad Earth · Shockenawe Mountain Breakdown](https://archive.org/details/rre2011-02-11.mk41.DINa.flac24)                                         | [FLAC · 88.2 kHz](https://archive.org/download/rre2011-02-11.mk41.DINa.flac24/rre2011-02-11s1t03.flac)                                                                  |
| [New Riders of the Purple Sage · Whatcha Gonna Do](https://archive.org/details/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192) | [FLAC · 192 kHz](https://archive.org/download/NRPS2011-09-15.MastrScheopMK41CMC6xtGraceV3SD744T192-24AudFlac24-192/Nrps2011-9-15.scheopsmasters1.07WhatchaGonnaDo.flac) |
| [311 · Rub A Dub](https://archive.org/details/311-2007-07-20.4023.flac24)                                                                            | [FLAC · 96 kHz](https://archive.org/download/311-2007-07-20.4023.flac24/311-2007-07-20t13.flac)                                                                         |
| [God Street Wine · One And One](https://archive.org/details/gsw2025-03-15.cmc6.mk4.flac24)                                                           | [FLAC · 192 kHz](https://archive.org/download/gsw2025-03-15.cmc6.mk4.flac24/gsw2025-03-15t13.flac)                                                                      |

### Commercial recordings

The 24 source tracks at 16 bits and 44 originals labelled 24-bit are listed below. The catalogue identifies the tested editions by checksum. No public links were available for these exact files.

| 16 bits         | Tracks                           |
| --------------- | -------------------------------- |
| Alastis         | Through Your Torpor              |
| Billy Martin    | Food World Shooter               |
| Black Sabbath   | End Of The Beginning             |
| Bolt Thrower    | Final Revelation                 |
| Danzig          | Twist of Cain                    |
| David Bowie     | Space Oddity                     |
| Deicide         | Lunatic of God's Creation        |
| Emigrate        | Eat You Alive                    |
| Euzen           | More From More                   |
| James Brown     | I Got You (I Feel Good)          |
| Marilyn Manson  | Cake and Sodomy                  |
| Nephasth        | Flames Triumph                   |
| Opeth           | In Mist She Was Standing         |
| Ozzy Osbourne   | Working Class Hero               |
| Portishead      | Mysterons                        |
| Rob Zombie      | Superbeast                       |
| Samael          | Sleep of Death · Jupiterian Vibe |
| Sepultura       | From the Past Comes the Storms   |
| Slayer          | Black Magic                      |
| Various Artists | The Ancient Queen                |
| Von Thronstahl  | National Anarchy in the EU       |
| Wardruna        | Ár var alda · Gravbakkjen        |

| 24 bits                              | Tracks                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deicide                              | One With Satan · From Unknown Heights You Shall Fall                                                                                                                                                                                                                                                                                                                                                                       |
| Judas Priest featuring Ozzy Osbourne | War Pigs (charity version)                                                                                                                                                                                                                                                                                                                                                                                                 |
| Marilyn Manson                       | Killing Strangers · God’s Gonna Cut You Down · Red Black and Blue · In the Air Tonight                                                                                                                                                                                                                                                                                                                                     |
| Opeth                                | Eternal Rains Will Come · Persephone · Garden of Earthly Delights · §1                                                                                                                                                                                                                                                                                                                                                     |
| Ozzy Osbourne                        | I Don’t Know · Over the Mountain · Bark at the Moon · The Ultimate Sin · Miracle Man · Mr. Tinkertrain · I Don’t Want to Change the World · Mama, I’m Coming Home · Desire · No More Tears · S.I.N. · Hellraiser · Time After Time · Zombie Stomp · A.V.H. · Road to Nowhere · Don’t Blame Me · Party With the Animals · Perry Mason · Gets Me Through · Not Going Away · Let It Die · Straight to Hell · Patient Number 9 |
| Portishead                           | Humming                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Rob Zombie                           | Teenage Nosferatu Pussy · The Triumph of King Freak (A Crypt of Preservation and Superstition) · F.T.W. 84                                                                                                                                                                                                                                                                                                                 |
| Royal Blood                          | Dead Company · Ten Over Ten                                                                                                                                                                                                                                                                                                                                                                                                |
| Sepultura                            | Tainted Love                                                                                                                                                                                                                                                                                                                                                                                                               |
| Various Artists                      | Misirlou (single version)                                                                                                                                                                                                                                                                                                                                                                                                  |
| Wardruna                             | Hertan                                                                                                                                                                                                                                                                                                                                                                                                                     |
