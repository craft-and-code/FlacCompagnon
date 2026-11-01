# Shared integrity references

These independently encoded references come from Aède’s committed playback fixture corpus (`crates/aede-core/tests/playback_fixtures/flac`). They contain synthetic audio, not recordings. The 32-bit fixtures retain low bits, extrema and stereo decorrelation; the Ogg fixture exercises FLAC carried in Ogg. Their originals and generation notes remain in that corpus. Tests never invoke an external encoder/verifier.
