# Lossy-transcode detection

The `Transcoded` finding looks for a codec quantization lattice left in PCM after a lossy AAC or MP3 source is decoded and then stored in a lossless container. It does not rely on a dark spectrum or a brick-wall cutoff. Those features occur in legitimate recordings often enough that they are shown as measurements, not used as a transcoding verdict.

## Files already encoded with a lossy codec

FlacCompagnon recognizes the decoded codec. **Lossy** identifies the format and the authenticity search is skipped for these tracks. Signal measurements such as cutoff, loudness and clipping are still available.

**Bandwidth hint** calls attention to a clear drop around 17 kHz or below in stereo MP3 or AAC at 44.1 or 48 kHz, with at least two seconds of audio and an average audio bitrate of at least 256 kbps. The bitrate is measured from the audio packets alone. These thresholds are a conservative display rule, independent of the authenticity findings.

The tooltip shows the audio bitrate and the effective cutoff. The hint looks for a pronounced drop in the main spectrum, using a floor of −55 dB relative to its peak. The regular cutoff column uses its own lower floor and can include weak residual energy. The source recording, encoder settings and deliberate filtering can all limit bandwidth. Use the hint to decide what to inspect or listen to. Click **lossy** or **bandwidth hints** above the table to filter it, or use those terms in the search field. If a saved report predates the bandwidth check, add its audio files again to evaluate the hint. The CLI refreshes the same recordings when its scan requests spectrum analysis.

## Principle

Lossy transform codecs quantize transform coefficients. Decoding produces PCM, but recomputing the codec analysis transform at the encoder's alignment can reveal that the coefficients remain unusually close to permitted quantization steps. The detector tests that proximity statistically over selected energetic frames and reports a lattice likelihood. The score is evidence for the tested model, not a probability that the file is lossy and not proof of origin.

AAC is tested from PCM with the codec's 2048-sample long windows and 256-sample short windows. The search considers the four AAC window shapes and all 1024 sample alignments, because a one-sample alignment error destroys the effect. It repeats this for both AAC window families, sine and Kaiser-Bessel-derived (KBD), because the encoder chooses one and the grid is only visible through the same one. Apple's encoder mostly uses sine windows and FFmpeg's uses KBD. MP3 needs its hybrid analysis chain: a 512-tap polyphase filterbank, 32 subbands, 18-point MDCTs and alias-reduction butterflies. It searches the 576 granule alignments. Stereo material is also examined in left/right and mid/side representations so ordinary joint stereo does not hide evidence.

The transform band layouts and windows come from the relevant codec standards. The implementation is written independently from those specifications and evaluates only the decoded samples supplied by FlacCompagnon.

### Judging the score by its contrast

A high score is not enough. Tonal, dark or very quiet lossless audio has bands that hold one partial, or nothing but noise, and those round well at **every** alignment. A codec grid exists at **one** alignment, the encoder's own frame boundary, and vanishes a sample or two away.

The verdict therefore uses the **contrast**: the distance between the best alignment's score and the median of the others, divided by their standard deviation. Each file supplies its own reference, so a pad and a drum loop don't have to share one fixed score threshold. A contrast of 8 or more creates the finding. Samples next to the best alignment are left out of the reference, and the spread never goes below what chance alone would cause.

## Result and applicability

The lattice result is included in the detection detail even when no finding occurs. This distinguishes “measured with no significant lattice evidence” from “the search did not complete.” A detected score creates the `Transcoded` finding only at the tabulated sample rates of 32, 44.1 and 48 kHz. At other rates, including higher rates the detail says that the lattice search is not applicable; it does not claim the source is lossless.

The authenticity summary becomes `Flagged` if this or either independent authenticity detection is positive. `Clean` means no completed detector raised a finding. It is not a certificate of recording history.

## Limits

The statistic assumes that, after the appropriate transform and scaling, uncompressed material does not concentrate on a codec grid as strongly as a matching transcode. Tonal, very quiet, processed or unusual signals can violate that model; the contrast is there to keep them from being flagged. Encoding, resampling, mixing, gain changes and re-encoding can weaken or erase a lattice. A codec or configuration outside the implemented analysis can also be missed.

### Calibration

The contrast threshold was set in December 2026 on 12 lossless synthesizer pads (16-bit, 44.1 kHz, one per key), synthetic signals and lossy versions made from six of the pads with LAME, FFmpeg AAC and Apple AAC. “Before” is the previous rule: a fixed score threshold, sine windows only and a smaller MP3 search.

| Set                                                    | Files | Flagged before | Flagged now | Contrast now          |
| ------------------------------------------------------ | ----: | -------------: | ----------: | --------------------- |
| Lossless: one-minute pad excerpts                      |   108 |             42 |           0 | up to 5.8             |
| Lossless: synthetic tones, chords, saws, noise, pulses |    40 |             27 |           0 | up to 6.6             |
| MP3 128, 192, 256 and V0, decoded                      |    24 |             22 |          24 | 19 to 76              |
| MP3 320, decoded                                       |     6 |              2 |           5 | 9 to 19, one at 6.2   |
| FFmpeg AAC 128 to 320, decoded                         |    24 |             15 |          24 | 14 to 218             |
| Apple AAC 128 to 320, decoded                          |    18 |             18 |          16 | 8 to 267, two below 8 |

The three lossy files no longer flagged come from pads whose lossless originals the previous rule flagged as well. These pads have little content above 8 to 10 kHz, which makes them a hard case. Calibration remains preliminary: the set holds no broad selection of commercial music.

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
