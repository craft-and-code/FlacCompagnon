# Native Opus integration fixtures

Original synthetic PCM tones encoded with the FFmpeg/libopus reference encoder; no third-party recording. These are the same small integration fixtures as Aède's shared audio suite. Mono contains 12,037 playable frames; stereo contains 48,013 at 48,000 Hz, with 1 kHz left and 2.7 kHz right. Amplitude is 6500/32768. Regeneration is documented in Aède `crates/aede-audio/tests/fixtures/generate-opus.py`. FFmpeg is a fixture generator/reference, never required to run these native tests.
