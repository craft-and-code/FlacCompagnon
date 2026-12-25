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

For tracks shorter than one window, the analyzer pads each channel with zeros. This is useful for display but gives the usual reduced frequency certainty of a short observation.

## Interpretation

The result reports the averaged response of the decoded material. It can help direct visual inspection in the spectrogram and explain a bandwidth observation. FlacCompagnon keeps it separate from `Transcoded`; transcoding uses codec re-quantization evidence instead. The [upsampling check](upsampling.md) measures the stability of the spectral transition and residual power on each channel.

A cutoff near Nyquist says only that the measured spectrum has bins above the content floor. A cutoff well below Nyquist says only that the averaged spectrum did not. Neither statement proves how a file was recorded, converted or encoded.

## Estimated source bitrate

The **Est. source** column reads the cutoff against reference encodes and gives an upper bound: `~192 kbps` means the bandwidth is typical of about 192 kbps **or less**. It is computed only where the references apply: stereo MP3 and AAC streams at 44.1 or 48 kHz, and lossless files at those rates in which the transcoding search found a lossy lattice. The search does not reliably tell MP3 from AAC, so such a file is shown as `MP3/AAC` and its bound must hold for both families. Everything else says **Not tested** (Opus, Vorbis, other rates) or a dash (no lossy source found). A file with no lowpass says **full band**: LAME V0 and AAC at 256 kbps keep the whole band, so the bandwidth says nothing about their bitrate.

A lossy file is marked **⚠** when it declares at least 1.2 times the bound, for example a 320 kbps MP3 whose bandwidth is typical of 192 kbps. Its analysis then also reports an unusually narrow bandwidth for the bitrate. The declared figure is the average of the audio packets, not the file size, so cover art and tags cannot cause the mark.

The references were measured by FlacCompagnon itself on the synthetic corpus built by `tools/test-corpus/make.sh` (pink noise, tones and a sweep, 44.1 kHz stereo), not taken from another tool:

| Encoder                             | Bitrate → cutoff                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| LAME 3.100 and 4.1, CBR (identical) | 96 → 15.2 kHz, 112 → 15.5, 128 → 16.8, 160 → 17.5, 192 → 18.9, 224/256 → 19.6, 320 → 20.3 |
| FFmpeg AAC                          | 96 → 16.5 kHz, 128 → 16.6, 160 → 19.2, 192 and 256 → full band                            |
| Apple AAC (`afconvert`)             | 96 → 15.8 kHz, 128 → 18.7, 160 → 19.2, 192 → 19.8, 256 → full band                        |

A cutoff counts as a reference's when it is at most 300 Hz above it, which merges LAME 96/112 and 224/256 into one class each. The two AAC encoders disagree by 2 kHz at 128 kbps, which is why the result is a bound and not a guess at the exact bitrate. Other encoders (Fraunhofer, older LAME presets, streaming services) choose their own lowpass: treat the estimate as a reason to listen, never as proof.

## Limits

The threshold is relative to the strongest spectral bin, so a small amount of high-frequency noise can extend the reported cutoff. Conversely, a genuine recording with natural roll-off, filtering or no ultrasonic instruments can read low. The average cannot locate changes in time. A cutoff also includes the spread of energy around a tone, so it can exceed the frequency of the tone itself.

## Tests

Regression tests compare identical and opposite channels, treble in opposite phase over common bass, and a quieter third channel.

```sh
cargo test -p flaccompagnon-core analysis::spectrum
cargo test -p flaccompagnon-core analysis::analyzer
```

For a manual visual check, compare 48 kHz broadband noise with and without a low-pass filter in the app's spectrum and spectrogram:

```sh
ffmpeg -n -f lavfi -i 'anoisesrc=color=white:amplitude=0.2:sample_rate=48000:duration=10:seed=42' -c:a pcm_s24le broadband-fixture.wav
ffmpeg -n -i broadband-fixture.wav -af 'lowpass=f=8000' -c:a pcm_s24le lowpass-fixture.wav
```

The filtered file should show reduced treble, but this filter has a gradual slope: do not expect the measured cutoff to be exactly 8 kHz. A lone 1 kHz sine does not supply a broadband control for this comparison.
