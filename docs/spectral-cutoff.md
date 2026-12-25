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

**Source Nyquist** in the inspector is half the source sample rate. For DSD, it describes the DSD clock. The cutoff and its percentage of Nyquist are calculated on the decoded PCM spectrum.

## Spectral rolloff (85%)

The rolloff is the first FFT bin at which accumulated power from 0 Hz reaches 85% of the total. It uses the same unsmoothed channel and window powers as the cutoff calculation, before conversion to decibels. Interior bins count twice because their negative-frequency counterparts carry equal power. DC and Nyquist count once. A quiet high-frequency band can extend the cutoff far beyond the rolloff.

The Advanced inspector shows the result for the track and keeps it fixed during zoom or pan. A silent or unavailable spectrum leaves the field empty. CSV and JSON reports store `spectral_rolloff_85_hz` in hertz. The PDF track page shows **Spectral rolloff (85%)** in kHz. Run **Spectral cutoff** again for tracks from older reports to obtain the value.

## Interpretation

The result reports the averaged response of the decoded material. It can help direct visual inspection in the spectrogram and explain a bandwidth observation. FlacCompagnon keeps it separate from `Transcoded`; transcoding uses codec re-quantization evidence instead. The [upsampling check](upsampling.md) measures the stability of the spectral transition and residual power on each channel.

A cutoff near Nyquist says only that the measured spectrum has bins above the content floor. A cutoff well below Nyquist says only that the averaged spectrum did not. Neither statement proves how a file was recorded, converted or encoded.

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
