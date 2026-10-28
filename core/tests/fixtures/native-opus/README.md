# Native Opus integration fixtures

Original synthetic PCM tones encoded with the FFmpeg/libopus reference encoder; no third-party recording. These are the same small integration fixtures as Aède's shared audio suite. Mono contains 12,037 playable frames; stereo contains 48,013 at 48,000 Hz, with 1 kHz left and 2.7 kHz right. Amplitude is 6500/32768. Regeneration is documented in Aède `crates/aede-audio/tests/fixtures/generate-opus.py`. FFmpeg is a fixture generator/reference, never required to run these native tests.

Explicit surround follow-up: these additional original fixtures are copied unchanged from Aède’s shared-audio corpus. Generators and channel conventions are documented in the corresponding `crates/aede-audio/tests/fixtures` directory of the shared source selected by Cargo.toml/Cargo.lock. FFmpeg is a fixture reference tool; source tests use native decoding.

- `opus-family1-1.opus` SHA-256: `8e79892fc77d0e385d52d9695b73284a594e844526d2065a03ae6de9743b92f8`
- `opus-family1-2.opus` SHA-256: `228869731e73d3322f315969a4b9c057f74201ae50fcd5ff0792a855b733cb21`
- `opus-family1-3.opus` SHA-256: `a1d3ca12acf29ed028a15cfafe017c2da696f53e1442b591a66d874b256fbcf1`
- `opus-family1-4.opus` SHA-256: `fea1f55b74f746a7b32af4b563a775e7f2146937647dd02640978f72a253751e`
- `opus-family1-5.opus` SHA-256: `71b35dbc2fea7255894de7e11a4e7b334eb54709e59361007eec3a8a5fa8829b`
- `opus-family1-6.opus` SHA-256: `09219ce0a150457ac247970ab0210bfae96d63f6e0066c16f524945c2b06be7e`
- `opus-family1-7.opus` SHA-256: `b7e5a2539e6c211842d4063f5b26d99334691d6ce707f607060e133f99fb7ad7`
- `opus-family1-8.opus` SHA-256: `4c095766ef25add8ca2e7be61c90cf1c2917b2de5dc1c2d65013c5e104ed89e6`
