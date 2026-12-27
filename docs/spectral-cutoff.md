# Spectral cutoff measurement

The cutoff column is a descriptive measurement of the highest frequency that still carries appreciable averaged spectral content. It is not, by itself, an authenticity verdict. A low cutoff may be musical, archival or deliberate; a high cutoff may come from noise rather than useful programme content.

## Calculation

The analyzer applies an 8192-point Hann-windowed FFT to each channel separately. It averages the squared magnitudes of each bin over all channels and complete windows, then converts the result to dB relative to the strongest bin. Reversing the polarity of one channel leaves its power unchanged. Even a high-frequency component that cancels in a mono mix contributes to the cutoff. At 44.1 kHz the nominal bin spacing is about 5.4 Hz.

A moving average includes up to five neighboring bins on each side to suppress isolated bins. The cutoff is the highest smoothed bin above −90 dB relative to the spectral peak. The app also measures approximately 3 kHz below and above that boundary:

| Value  | Meaning                                                                           |
| ------ | --------------------------------------------------------------------------------- |
| Cutoff | Highest frequency with content above the floor                                    |
| Cliff  | Mean level below the cutoff minus mean level above it; a positive value is a drop |
| Above  | Mean level in the band above the cutoff, relative to the spectral peak            |

The measurement normally uses complete windows. If the track is shorter than one window or all complete windows have zero spectral power, the analyzer applies a Hann taper to the available tail before padding it with zeros to 8192 samples. A short observation has limited frequency resolution. When complete windows already contain energy, the partial tail stays out of the average.

If the only energy comes from impulses at the first sample of complete windows, the Hann taper would erase them. In this case the analyzer uses their flat frequency response.

For example, consider 4096 samples of a 1.5 kHz sine wave at 96 kHz. With or without 8192 preceding zero samples, the cutoff is about 1.57 kHz and the 85% rolloff is about 1.51 kHz. The taper and smoothing spread some power over neighboring bins.

**Source Nyquist** in the inspector is half the source sample rate. For DSD, it describes the DSD clock. The cutoff and its percentage of Nyquist are calculated on the decoded PCM spectrum.

With no measured spectral energy, including on digital silence, both the cutoff and the rolloff are unavailable. A measured rolloff of 0 Hz can describe energy at DC.

## Spectral rolloff (85%)

The rolloff is the first FFT bin at which accumulated power from 0 Hz reaches 85% of the total. It uses the same unsmoothed channel and window powers as the cutoff calculation, before conversion to decibels. Interior bins count twice because their negative-frequency counterparts carry equal power. DC and Nyquist count once. A quiet high-frequency band can extend the cutoff far beyond the rolloff.

The Advanced inspector shows the result for the track and keeps it fixed during zoom or pan. A silent or unavailable spectrum leaves the field empty. CSV and JSON reports store `spectral_rolloff_85_hz` in hertz. The PDF track page shows **Spectral rolloff (85%)** in kHz. Run **Spectral cutoff** again for tracks from older reports to obtain the value.

## Interpretation

The result reports the averaged response of the decoded material. It can help direct visual inspection in the spectrogram and explain a bandwidth observation. FlacCompagnon keeps it separate from `Transcoded`; transcoding uses codec re-quantization evidence instead. The [upsampling check](upsampling.md) measures the stability of the spectral transition and residual power on each channel.

A cutoff near Nyquist says only that the measured spectrum has bins above the content floor. A cutoff well below Nyquist says only that the averaged spectrum did not. Neither statement proves how a file was recorded, converted or encoded.

## Estimated bitrate

**Bitrate** and **Est. bitrate** are hidden by default. Enable the two columns from the table header menu. FlacCompagnon remembers their visibility across launches. In **Full analysis results → Source & integrity**, **Est. bitrate** appears directly below **Bitrate**.

The estimate uses the spectral edge to compare the track with reference encodes. A lossy encoder removes the treble above a limit that depends on its bitrate; saving the result at a higher bitrate does not bring it back, so a 320 kbps MP3 made from a 128 kbps one still stops where the 128 did.

| Est. bitrate                | Meaning                                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Same as Bitrate             | Nothing suggests a lower one. The number is repeated, not measured separately                                                                   |
| Lower, with ⚠               | The file was probably made from a lower-quality encode                                                                                          |
| Lower, without ⚠            | A lossless file with a sharp cut that no codec trace confirms; a filter in the recording can do the same                                        |
| Same as Bitrate, greyed out | Not tested: Opus (same bandwidth from about 64 kbps up), codecs without references, mono and multichannel files, DSD, or a report saved earlier |

Hover the cell for the cutoff and the reason.

The PDF shows **Not checked** in **Bandwidth for bitrate** if the spectrum has no usable bandwidth measurement or the lossy bitrate comparison is unavailable. It shows **Normal** for a compatible estimate on supported MP3, AAC and Vorbis tracks.

### Bitrate without the cover

**Bitrate** counts the audio packets, not the file. A 1 MB cover adds about 40 kbps to a three-and-a-half-minute track, which would make an honest 320 kbps MP3 look inflated next to its estimate. FLAC files leave out their metadata blocks, which hold the cover and padding. APE, WavPack, Musepack and DSD decoders do not report their packets, so those files use size × 8 ÷ duration.

### An encoder's cut or fading treble

A low cutoff is not enough: a dark recording has one too. The estimate compares the mean level from 6% to 2% below the cutoff with the mean from 2% to 6% above it. These bands scale with the frequency, so the drop measures a slope. The reference encodes drop by 42 to 102 dB and MP3 or AAC decoded to 16-bit FLAC by 66 to 68 dB, while a steep 48 dB/octave roll-off drops by about 6 dB. Below 20 dB the cutoff is ignored and the estimate repeats the bitrate.

### Comparison with reference encodes

The estimate is the highest bitrate whose reference cutoff is at most 300 Hz above the measured one. For MP3, AAC and Vorbis it replaces the bitrate only when the file has at least 1.2 times as much, which leaves room for VBR tracks above their preset's average. Its analysis then also reports an unusually narrow bandwidth for the bitrate. References apply to stereo files at 44.1 or 48 kHz.

Lossless files, from 44.1 kHz up, are compared with the MP3 and AAC references together, because the transcoding search does not reliably tell the two apart. When that search found a codec trace, the estimate is marked ⚠ and reaches at most 320 kbps, also when the source kept the full band. Without the trace, only cuts typical of 256 kbps or less lower the number: converters and mastering filters also cut at 20 kHz.

The references were measured by FlacCompagnon itself on the synthetic source built by `tools/test-corpus/make.sh` (pink noise, tones and a sweep, 44.1 kHz stereo), not taken from another tool:

| Encoder                             | Bitrate → cutoff                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| LAME 3.100 and 4.1, CBR (identical) | 96 → 15.2 kHz, 112 → 15.5, 128 → 16.8, 160 → 17.5, 192 → 18.9, 224/256 → 19.6, 320 → 20.3 |
| LAME 3.100, VBR                     | V3 → 18.2 kHz, counted as 192; the other presets share a CBR cutoff, V0 keeps full band   |
| FFmpeg 9.1 AAC                      | 96 → 16.5 kHz, 128 → 16.6, 160 → 19.2, 192 and 256 → full band                            |
| FFmpeg 6.1 AAC                      | 96 → 16.6 kHz, 128 → 17.3, 160 → 19.2, 192 → 19.4, 224 and up → full band                 |
| Apple AAC (`afconvert`)             | 96 → 15.8 kHz, 128 → 18.7, 160 → 19.2, 192 → 19.8, 256 → full band                        |
| libvorbis, nominal bitrate          | 64 → 15.2 kHz, 80 → 15.9, 96 → 16.6, 112 → 17.3, 128 → 19.0                               |

### What it cannot tell

- A source that kept the full band leaves no cut. An Opus file saved again as a 320 kbps MP3 reads 320.
- Encoders choose their own cutoff. The two AAC families disagree by 2 kHz at 128 kbps, and Fraunhofer, older LAME presets and streaming services were not measured.
- The threshold was set on synthetic audio. Very quiet treble can hide a real cut below the content floor; the estimate then repeats the bitrate.

Treat a lower number as a reason to listen, never as proof.

## Limits

The threshold is relative to the strongest spectral bin, so a small amount of high-frequency noise can extend the reported cutoff. Conversely, a genuine recording with natural roll-off, filtering or no ultrasonic instruments can read low. The average cannot locate changes in time. A cutoff also includes the spread of energy around a tone, so it can exceed the frequency of the tone itself.

## Tests

Regression tests compare identical and opposite channels, treble in opposite phase over common bass, and a quieter third channel.

```sh
cargo test -p flaccompagnon-core analysis::spectrum
cargo test -p flaccompagnon-core analysis::bitrate_estimate
cargo test -p flaccompagnon-core analysis::analyzer
```

For a manual visual check, compare 48 kHz broadband noise with and without a low-pass filter in the app's spectrum and spectrogram:

```sh
ffmpeg -n -f lavfi -i 'anoisesrc=color=white:amplitude=0.2:sample_rate=48000:duration=10:seed=42' -c:a pcm_s24le broadband-fixture.wav
ffmpeg -n -i broadband-fixture.wav -af 'lowpass=f=8000' -c:a pcm_s24le lowpass-fixture.wav
```

The filtered file should show reduced treble, but this filter has a gradual slope: do not expect the measured cutoff to be exactly 8 kHz. A lone 1 kHz sine does not supply a broadband control for this comparison.
