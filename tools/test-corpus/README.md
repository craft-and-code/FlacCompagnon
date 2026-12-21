# Test corpus

`make.sh` builds about 31 short audio files whose history is known: genuine CD and hi-res sources, 16-in-24 padding, a 44.1 → 96 kHz resample, MP3/AAC/Opus decoded back into FLAC, MP3/AAC re-encoded at a higher bitrate than their source, FLAC files with a missing, wrong or truncated MD5/stream, a renamed WAV and the same audio in ALAC, WavPack, WAV and AIFF.

```bash
tools/test-corpus/make.sh            # writes test-corpus/ (ignored by git)
tools/test-corpus/make.sh /tmp/corp  # or any folder
```

It needs `ffmpeg` (with libmp3lame, libopus and WavPack), `lame`, `flac` and `python3`; on macOS it also uses Apple's AAC encoder when FFmpeg offers `aac_at`. `lossyWAV` and the WavPack command-line tools (`wavpack`, `wvunpack`) are optional: without them the two traps that need them are skipped and the run says so. `CORPUS_SECONDS` sets the length (default 12 s); a full run takes a few seconds and about 40 MB.

The audio is synthetic (pink noise, two tones and a sweep from FFmpeg's `lavfi`), so the files contain no recording and can be shared. `MANIFEST.tsv` lists each file's history and the expected result; it is the ground truth, not whatever the app currently reports. Encoder versions change cutoffs and lattice scores, so record them when a measurement from this corpus is quoted.

`lossy/fake256-aac-from-128.m4a` is refused by the analyzer on purpose, not by mistake. FFmpeg 9.1 ends the AAC edit inside the last coded packet, and the native AAC profile refuses that layout. `docs/shared-audio.md` explains why and lists the encoders affected.

## Known traps

`traps/` holds histories that commonly fool spectral detectors, in either direction. Their `expected` column is the true history; a detector may legitimately miss the hard ones, and the point is to see how it fails.

| File                              | History                                                                                   | Why it is a trap                                                                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enhanced-from-mp3-128.flac`      | LAME 128 kbps, then a shelf EQ, compression, limiting and 24-bit output                   | Mastering-style "enhancers" (Platinum Notes is the best-known) reshape the top of the spectrum and can hide a codec cutoff.                        |
| `fake320-from-256.mp3`            | LAME 320 re-encoded from LAME 256                                                         | The source lowpass sits close to a genuine 320's own.                                                                                              |
| `mp3-320-fullband.flac`           | LAME 320 with its lowpass disabled, decoded to FLAC                                       | Stands in for Fraunhofer-style 320 kbps files, which keep the full band, so there is no cutoff to find. No Fraunhofer encoder is freely available. |
| `dark-analog-master.flac`         | Genuine 16/44.1 with a gentle analog-style rolloff and a hiss floor                       | The opposite trap: little high-frequency content, but no brickwall. It must not be reported.                                                       |
| `lossywav-standard.flac`          | lossyWAV `--standard`, packed by FLAC ("lossyFLAC")                                       | Optional. Removes bits below the noise floor and keeps the full band.                                                                              |
| `wavpack-hybrid-320.wv` / `.flac` | WavPack hybrid at 320 kbps without its `.wvc` correction file, and the same audio in FLAC | Optional. A lossy WavPack file looks like a lossless one by extension, and keeps the full band.                                                    |

Measured with FlacCompagnon 0.12.1, LAME 4.1 and FFmpeg 9.1 on macOS (`flaccompagnon -a authenticity -a spectrum test-corpus/traps`):

| File                         | Authenticity                                 | Cutoff    |
| ---------------------------- | -------------------------------------------- | --------- |
| `enhanced-from-mp3-128.flac` | Flagged, lattice score 0.118                 | ~16.9 kHz |
| `fake320-from-256.mp3`       | Lossy (no transcoding check for lossy files) | ~19.6 kHz |
| `mp3-320-fullband.flac`      | Flagged, lattice score 0.310                 | full band |
| `dark-analog-master.flac`    | Clean, lattice score 0.009                   | full band |

The lossyWAV and WavPack hybrid cases have not been measured yet.
