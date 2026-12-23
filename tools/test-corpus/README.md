# Test corpus

`make.sh` builds 30 short audio files with a known history, plus up to four optional samples. The corpus includes genuine CD and hi-res sources, 16-in-24 padding, a 44.1 → 96 kHz resample, MP3/AAC/Opus decoded back into FLAC, MP3/AAC re-encoded at a higher bitrate than their source, FLAC files with a missing, wrong or truncated MD5/stream, a renamed WAV and the same audio in ALAC, WavPack, WAV and AIFF.

```bash
tools/test-corpus/make.sh            # writes test-corpus/ (ignored by git)
tools/test-corpus/make.sh /tmp/corp  # or any folder
```

It needs `ffmpeg` (with libmp3lame, libopus and WavPack), `lame`, `flac` and `python3`; on macOS it also uses Apple's AAC encoder when FFmpeg can run `aac_at`. `lossyWAV` and the WavPack command-line tools (`wavpack`, `wvunpack`) are optional: without them the two traps that need them are skipped and the run says so. `CORPUS_SECONDS` sets the length (default 12 s); a full run takes a few seconds and about 40 MB.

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
| `lossywav-standard.flac`          | lossyWAV `--quality standard`, packed by FLAC with 512-sample blocks ("lossyFLAC")        | Optional. Removes bits below the noise floor and keeps the full band.                                                                              |
| `wavpack-hybrid-320.wv` / `.flac` | WavPack hybrid at 320 kbps without its `.wvc` correction file, and the same audio in FLAC | Optional. A lossy WavPack file looks like a lossless one by extension, and keeps the full band.                                                    |

Measured on macOS with FlacCompagnon 0.12.1, LAME 4.0, FFmpeg 9.1, the [lossyWAV 1.4.2 POSIX port](https://github.com/MoSal/lossywav-for-posix) and WavPack 5.9.0 (`flaccompagnon --show-results test-corpus/traps`, default 12-second samples):

| File                         | Authenticity                                                           | Cutoff    |
| ---------------------------- | ---------------------------------------------------------------------- | --------- |
| `enhanced-from-mp3-128.flac` | Clean, lattice score 0.122, contrast 5.5 (missed)                      | ~16.9 kHz |
| `fake320-from-256.mp3`       | Lossy (MP3)                                                            | ~19.6 kHz |
| `mp3-320-fullband.flac`      | Flagged for transcoding, lattice score 0.374, contrast 76              | Full band |
| `dark-analog-master.flac`    | Clean, lattice score 0.010, contrast 3.0                               | Full band |
| `lossywav-standard.flac`     | Flagged for upscaling (11 occupied bits in 16-bit samples in this run) | Full band |
| `wavpack-hybrid-320.wv`      | Authenticity verdict unavailable; decoded successfully                 | Full band |
| `wavpack-hybrid-320.flac`    | Clean, lattice score 0.009                                             | Full band |

`enhanced-from-mp3-128.flac` was flagged before the verdict moved from the score to its [contrast](../../docs/transcoding.md#judging-the-score-by-its-contrast), but not because its codec grid survived: the earlier rule also flagged this corpus's genuine source after a plain 16.8 kHz low-pass, with no codec involved. The equalizer, compressor and limiter bring the contrast from 346 (the same MP3 without them) down to 5.5, so this file is a known false negative.

The transcoding rows were measured again with that change; the lossyWAV and WavPack rows date from the previous detector.

The WavPack tool confirmed hybrid lossy mode for the `.wv` file, with no correction file. PCM comparison confirmed that both tools modified the original audio, and that each FLAC preserved the PCM it received. The hybrid FLAC is a known false negative of the current detector. The lossyWAV finding describes the observed reduction in effective bit depth. A second generation reproduced all seven verdicts, with 12 occupied bits in the lossyWAV sample.

See the [lossyWAV documentation](https://wiki.hydrogenaudio.org/index.php?title=Lossywav) for the processing block size at 44.1 kHz.
