# Lossy-transcode detection

The `Transcoded` finding looks for a codec quantization lattice left in PCM after a lossy AAC or MP3 source is decoded and then stored in a lossless container. It does not rely on a dark spectrum or a brick-wall cutoff. Those features occur in legitimate recordings often enough that they are shown as measurements, not used as a transcoding verdict.

## Files already encoded with a lossy codec

FlacCompagnon recognizes the decoded codec. **Lossy** identifies the format and the authenticity search is skipped for these tracks. Signal measurements such as cutoff, loudness and clipping are still available.

**Bandwidth hint** calls attention to a clear drop around 17 kHz or below in stereo MP3 or AAC at 44.1 or 48 kHz, with at least two seconds of audio and an average audio bitrate of at least 256 kbps. The bitrate is measured from the audio packets alone. These thresholds are a conservative display rule, independent of the authenticity findings.

The tooltip shows the audio bitrate and the effective cutoff. The hint looks for a pronounced drop in the main spectrum, using a floor of −55 dB relative to its peak. The regular cutoff column uses its own lower floor and can include weak residual energy. The source recording, encoder settings and deliberate filtering can all limit bandwidth. Use the hint to decide what to inspect or listen to. Click **lossy** or **bandwidth hints** above the table to filter it, or use those terms in the search field. If a saved report predates the bandwidth check, add its audio files again to evaluate the hint. The CLI refreshes the same recordings when its scan requests spectrum analysis.

## Principle

Lossy transform codecs quantize transform coefficients. Decoding produces PCM, but recomputing the codec analysis transform at the encoder's alignment can reveal that the coefficients remain unusually close to permitted quantization steps. The detector tests that proximity statistically over selected energetic frames and reports a lattice likelihood. The score is evidence for the tested model, not a probability that the file is lossy and not proof of origin.

AAC is tested from PCM with the codec's 2048-sample long windows and 256-sample short windows. The search considers the four AAC window shapes and all 1024 sample alignments, because a one-sample alignment error destroys the effect. MP3 needs its hybrid analysis chain: a 512-tap polyphase filterbank, 32 subbands, 18-point MDCTs and alias-reduction butterflies. It searches the 576 granule alignments. Stereo material is also examined in left/right and mid/side representations so ordinary joint stereo does not hide evidence.

The transform band layouts and windows come from the relevant codec standards. The implementation is written independently from those specifications and evaluates only the decoded samples supplied by FlacCompagnon.

## Choosing passages

Each group uses the highest-energy available frames, ranked on mono or the stereo sum. Later groups exclude the full analysis windows of earlier ones. MP3 prefers eight non-silent frames without full-scale samples in either input, including filterbank history. If too few qualify, it takes the eight loudest available frames. Clipping can obscure a signature.

For stereo MP3, the detector compares the first peak with up to three later groups. If the first position fails to repeat, two later peaks above the MP3 threshold at the same position or a common peak across all twelve left, right and Mid measurements can still provide evidence. **When AAC is already present, this fallback requires both agreements at the same position.** The result then includes both signatures. The detector never infers the order in which the codecs were used.

Each AAC group uses 64 frames. The first two groups compare alignment modulo the 128-sample short block. Coefficients rounding entirely to zero may help locate a position but cannot supply a positive score. Without a primary MP3 match, the detector also looks for an exact position among the four strongest individual or neighbourhood candidates in both groups. A neighbourhood spans four offsets either side and wraps at the frame boundary. Only the centre's own protected score counts.

If an isolated AAC score exceeds the threshold, two more groups may establish an exact match. After a miss without a primary MP3 match, the detector retries at **one eighth of the original amplitude**. This changes only the analysis copy. The retry requires two above-threshold scores at the same position. The score thresholds remain **0.0125 for AAC** and **0.031 for MP3**.

Mono and tracks with only one complete group keep their single-group search. A detector lacking even one complete group cannot clear a file. When both codecs respond, the displayed score comes from the stronger score relative to its own threshold. An isolated high peak can fail the agreement tests, so use the verdict rather than applying a threshold to the exported score.

## Alignment contrast for single-channel MP3

Some uncompressed tones score highly at many MP3 alignments. After the usual search, an MP3 candidate from a file with one channel must also stand out from the scores elsewhere in its grid, when the full grid is available. The comparison reuses the scores and trial counts from the original sweep. The usual likelihood threshold still applies and the initial MP3 candidate is still used during the AAC search.

The contrast measures how far the winning score lies above the background median in units of its standard deviation. It excludes two neighbours on either side, wrapping at the grid boundary, and uses the nominal sampling noise as a minimum spread. A measured contrast below **8** clears only the MP3 signature. If the contrast is unavailable, the original verdict applies. [Contrast proposal](https://github.com/craft-and-code/FlacCompagnon/pull/43)

All 20 MP3 LAME and 20 AAC mono encodes tested at 32, 44.1 or 48 kHz kept the expected signature. The check cleared three false MP3 signatures on nine uncompressed tonal controls. Those three mono tones still matched the AAC detector.

## Reading the AAC confidence indicator

Hover over **Transcoded** or open the advanced results. The AAC qualifier describes how well a position repeats. It never removes the finding, changes the MP3 result or certifies the source.

| Indicator  | Interpretation                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable     | One candidate passed in both groups after each of three virtual shifts (+37, +317 and −911 samples), and in two additional groups on the original timeline. |
| Uncertain  | The initial AAC evidence did not repeat consistently. Short attacks can do this, as can some genuine high-bitrate AAC conversions.                          |
| Unverified | There was insufficient independent material for this control, or the input was mono.                                                                        |

The probe selects new passages at each shift and checks only the predicted positions at the gain that produced the finding. It never rescans the whole grid. There is no AAC confidence indicator for MP3 alone.

The nine-batch experiment used 572 known conversions and 179 witnesses. Making the probe mandatory would have removed 29 known conversions, including 28 FFmpeg AAC files, for two fewer witness alerts. All six false alerts on twelve separate synthetic PCM controls were marked uncertain. The musical witnesses have unknown production histories. These counts describe the development corpus.

The JSON report stores `detections.transcode_signatures` with `mp3` and `aac` on new positive results. The CSV columns for these results are `transcode_signatures` and `aac_confidence` (`stable`, `uncertain` or `unverified`). Missing information leaves the corresponding cell empty. The PDF reports the signatures under Authenticity. Older reports still open and can be refreshed by rerunning the authenticity check.

In CSV, `transcoding=false` means the search completed without a finding. If the search is unavailable or incomplete, both `transcoding` and `lattice_score` are empty.

## Validation study

On **751 WAVs**, the current detector found **551 of 572 known conversions**, up from 536 with the initial FlacCompagnon detector. It also identified the expected codec in 550 cases, up from 493.

The December 2026 campaign took **about 14 hours** to refine and validate the detector, including the follow-up on mono MP3. This is the cumulative time of the recorded work sessions, rounded to the nearest half hour. The benchmarks below measure individual detector runs.

### How we tested the detector

1. **Prepare known inputs.** Nine batches used complete tracks and conversions to AAC with FFmpeg or Apple AudioToolbox, and to MP3 with LAME or Shine. Each converter provided a known last codec. The tools received 24-bit PCM WAVs. The witnesses include recordings before conversion, alternate-rate copies and synthetic signals.
2. **Compare the detectors.** We reused 216 fingerprint-matched verdicts from the original FlacCompagnon release code and reran that detector on the other 535 WAVs. The reference runs used LAC 2.0.5 and Olivier Derrien’s AAC and MP3 research scripts under GNU Octave. The Rust implementation follows the published method and keeps its own passage and agreement rules. [Protocol and data](research/transcoding/comparison/README.md).
3. **Check the final rules.** We retained multiple passage groups, the same-position MP3 fallback when AAC also responds, the AAC retry at one eighth amplitude and the AAC confidence indicator. We optimized the quantization arithmetic and checked the scores, positions, signatures and confidence on the same 32 WAVs and two specific AAC retry examples. [Development notes](research/transcoding/development/README.md).

### Detection and codec identification

| Detector                       | Known conversions flagged | Correct codec included | Correct codec alone | Witnesses flagged |
| ------------------------------ | ------------------------: | ---------------------: | ------------------: | ----------------: |
| FlacCompagnon, initial         |          536/572 (93.71%) |                493/572 |             203/572 |            41/179 |
| **FlacCompagnon, current**     |      **551/572 (96.33%)** |            **550/572** |         **545/572** |        **21/179** |
| Derrien’s scripts under Octave |          505/572 (88.29%) |                424/572 |             262/572 |            33/179 |
| LAC 2.0.5                      |          217/572 (37.94%) |                      — |                   — |             6/179 |

A flag counts even when the expected codec is missing from the result. Correct codec included accepts a dual signature. For LAC we count only its overall _Transcoded_ verdict. Its output gives no codec family, and other verdicts cannot be counted as transcoding alerts. The 179 witnesses include musical material whose earlier encoding history is unknown. This is a development corpus with multiple exports per recording. [Results by WAV](research/transcoding/comparison/results.tsv).

FlacCompagnon gained **28** conversion alerts and lost **13**, including 11 FFmpeg AAC alerts. The ten net LAME and twelve net Shine detections account for most of the improvement. The FFmpeg AAC group went from 157 to 150 flags, while correct AAC identification rose from 139 to 150.

### PCM controls

| On twelve additional synthetic PCM signals | False alerts |
| ------------------------------------------ | -----------: |
| FlacCompagnon, initial                     |         9/12 |
| FlacCompagnon, current                     |         6/12 |
| Derrien’s scripts under Octave             |        10/12 |
| LAC 2.0.5                                  |         0/12 |

All six current FlacCompagnon alerts carry **Uncertain** AAC confidence. The two short synthetic noises in the main corpus are separate from these twelve cases. [PCM results](research/transcoding/comparison/pcm.tsv).

### Calculation time

The three-tool session used the same **32 WAVs** from eight full CC0 recordings. The Rust prototype included the AAC confidence probe, WAV reading and diagnostic output. LAC ran its standard scan under Rosetta. The reference scripts ran in Octave 11.3.0 with accelerated numeric routines and six processes per model. The AAC and MP3 script times are added together.

| Three-tool session                          |       Total |
| ------------------------------------------- | ----------: |
| LAC 2.0.5                                   | **27.06 s** |
| FlacCompagnon prototype with AAC confidence |    204.85 s |
| Derrien’s accelerated Octave scripts        |    279.02 s |

A separate paired run measured the final optimization on those same WAVs after PCM loading, with alternating order per file. Use this run to measure the optimization gain.

| Paired Rust run      |   WAVs |       Before |    Optimized |
| -------------------- | -----: | -----------: | -----------: |
| Source recordings    |      8 |      77.10 s |      65.34 s |
| AAC FFmpeg and Apple |     16 |     101.99 s |      87.62 s |
| MP3 LAME             |      8 |      28.21 s |      24.32 s |
| **Total**            | **32** | **207.30 s** | **177.28 s** |

The optimization saved **14.5%** in the paired run and preserved the complete detector result for every file. The two additional retry cases at 44.1 and 48 kHz kept their AAC findings. [Per-file timings for both sessions](research/transcoding/comparison/timings.tsv) · [One-eighth retry controls](research/transcoding/comparison/aac-eighth-gain.tsv).

## Result and applicability

The lattice result is included in the detection detail even when no finding occurs. This distinguishes “measured with no significant lattice evidence” from “the search did not complete.” A detected score creates the `Transcoded` finding only at the tabulated sample rates of 32, 44.1 and 48 kHz. At other rates, including higher rates the detail says that the lattice search is not applicable; it does not claim the source is lossless.

The authenticity summary becomes `Flagged` if this or either independent authenticity detection is positive. `Clean` means no completed detector raised a finding. It is not a certificate of recording history.

## Limits

The statistic assumes that, after the appropriate transform and scaling, uncompressed material does not concentrate on a codec grid as strongly as a matching transcode. Tonal, very quiet, processed or unusual signals can violate that model. Encoding, resampling, mixing, gain changes and re-encoding can weaken or erase a lattice. A codec or configuration outside the implemented analysis can also be missed.

Calibration remains preliminary: a pure lossless 24-bit sine can still cross the AAC threshold.

The score must therefore be read with the reported applicability and any skip reason. It should not be converted into a percentage or used alone to make a provenance claim.

## Tests

The core suite tests transform construction, grids, thresholding, alignment selection and end-to-end classification. Run:

```sh
cargo test -p flaccompagnon-core transcode
cargo test -p flaccompagnon-core analysis::detections
```

A manual AAC fixture can be made with FFmpeg by encoding a WAV to AAC and decoding it back to FLAC. The resulting fixture is useful for checking the user flow; its outcome can vary with the installed encoder and programme material:

```sh
ffmpeg -n -f lavfi -i 'aevalsrc=0.2*sin(2*PI*997*t)+0.1*sin(2*PI*3401*t):s=48000:d=60' -c:a pcm_s24le source.wav
ffmpeg -n -i source.wav -c:a aac -b:a 128k encoded.m4a
ffmpeg -n -i encoded.m4a -c:a flac aac-roundtrip.flac
```

## Appendix – Public recordings

The [144 public source recordings](research/transcoding/comparison/sources.tsv) list title, artist, sample rate and source page. Both timing sessions used the following eight recordings.

- [WinAAA · winaaa bgm alluring v1](https://archive.org/details/winaaa-bgm-cc0)
- [Sheila Firestone · Psalm 117](https://archive.org/details/sheilafirestone_psalm-117)
- [Various Artists · Albumleaf in E major](https://archive.org/details/musopen-chopin-complete-works-flac)
- [DJ Saint-Hubert · DJ Saint-Hubert - budgetlord 1 - 03 unecessacid (bonus)](https://archive.org/details/dj-saint-hubert-budgetlord-1_202605)
- [Erec Stebbins · 03TopsyAndTurvy](https://archive.org/details/still-life-with-typhoon-album)
- [JP Nyman · bug beat and small potatoes](https://archive.org/details/bug-beat-and-small-potatoes)
- [Keith and Elena Johnson · Singing Bowl Meditation in E CC0](https://archive.org/details/singing-bowl-meditation-in-e-cc0)
- [Pablo Perez · Sun Juice 1.2](https://archive.org/details/freemusictracks004)
