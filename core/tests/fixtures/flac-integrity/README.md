# Shared integrity references

These independently encoded references come from Aède’s committed playback fixture corpus (`crates/aede-core/tests/playback_fixtures/flac`). They contain synthetic audio, not recordings. The 32-bit fixtures retain low bits, extrema and stereo decorrelation; the Ogg fixture exercises FLAC carried in Ogg. Their originals and generation notes remain in that corpus. Tests never invoke an external encoder/verifier.

`spectrogram-24-streaminfo.flac` is a synthetic 3 kHz sine wave with 1,920 mono
samples at 96 kHz / 24 bits, encoded with FFmpeg. The second frame uses sample
size code zero (its depth comes from STREAMINFO) and has freshly computed frame
and header CRCs. The PCM and its STREAMINFO MD5 are unchanged. The resulting
file passes the reference `flac -t` check.
