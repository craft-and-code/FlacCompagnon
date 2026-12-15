# MP3 bandwidth references

These files contain 2.2 seconds of synthetic stereo white noise at 44.1 kHz.
FFmpeg generates each channel with `anoisesrc` (amplitude 0.1, seeds 912 and
471), combines them with `amerge`, and encodes with `libmp3lame`.

| Fixture           | MP3 bitrate | Encoder low-pass |
| ----------------- | ----------: | ---------------: |
| `limited-320.mp3` |    320 kbps |        16,000 Hz |
| `limited-128.mp3` |    128 kbps |        16,000 Hz |
| `full-320.mp3`    |    320 kbps |        20,500 Hz |

These variants isolate the effect of bitrate and bandwidth. The regression
tests use the checked-in bytes and need no external encoder.

`limited-source-320.aac` uses the same two noise seeds at 32 kHz, resampled
to 48 kHz with `aresample=48000:filter_size=128` before encoding AAC at a
320 kbps target in ADTS. This leaves an effective bandwidth around 16 kHz
with weaker AAC residuals at higher frequencies.
