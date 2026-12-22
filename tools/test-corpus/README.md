# Test corpus

`make.sh` builds about 27 short audio files whose history is known: genuine CD and hi-res sources, 16-in-24 padding, a 44.1 → 96 kHz resample, MP3/AAC/Opus decoded back into FLAC, MP3/AAC re-encoded at a higher bitrate than their source, FLAC files with a missing, wrong or truncated MD5/stream, a renamed WAV and the same audio in ALAC, WavPack, WAV and AIFF.

```bash
tools/test-corpus/make.sh            # writes test-corpus/ (ignored by git)
tools/test-corpus/make.sh /tmp/corp  # or any folder
```

It needs `ffmpeg` (with libmp3lame, libopus and WavPack), `lame`, `flac` and `python3`; on macOS it also uses Apple's AAC encoder when FFmpeg can run `aac_at`. `CORPUS_SECONDS` sets the length (default 12 s); a full run takes a few seconds and about 40 MB.

The audio is synthetic (pink noise, two tones and a sweep from FFmpeg's `lavfi`), so the files contain no recording and can be shared. `MANIFEST.tsv` lists each file's history and the expected result; it is the ground truth, not whatever the app currently reports. Encoder versions change cutoffs and lattice scores, so record them when a measurement from this corpus is quoted.

`lossy/fake256-aac-from-128.m4a` is refused by the analyzer on purpose, not by mistake. FFmpeg 9.1 ends the AAC edit inside the last coded packet, and the native AAC profile refuses that layout. `docs/shared-audio.md` explains why and lists the encoders affected.
