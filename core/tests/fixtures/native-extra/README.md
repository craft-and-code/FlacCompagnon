# Shared additional-codec input fixtures

These unchanged, generated test signals come from Aède's `crates/aede-audio/tests/fixtures/native-extra`; they contain no third-party recordings. The canonical generators, provenance and independent PCM references live with that common decoder. No reference encoder/FFmpeg executable is needed to run these fixture tests.

- `track.wv`: existing generated stereo integer WavPack, 44,100 frames at 44.1 kHz.
- `ramp.ape`: original Phémios CUE ramp, APE 3.99 stereo PCM16, 132,300 frames at 44.1 kHz. Left `frame % 30001 - 15000`, right its negative.
- `tone-sv8.mpc`: official Musepack r475 encoder, 44,113 stereo frames at 44.1 kHz; distinct 997/2,711 Hz channels.
- `speex-{nb,wb,uwb}.spx`: official libspeex 1.2.1 public encoder APIs, original 997/2,711 Hz PCM16 inputs at 8/16/32 kHz, channels 1/2/2 and frames-per-packet 1/2/1. Counted coded lengths are 8,160/16,640/32,640; the original gapless window is not inferred.

Tests exercise actual complete-frame counts, properties, two-pass spectral input, cancellation between sink calls, unchanged source bytes and unknown integer precision for lossy codecs. `sha256.json` records the copied bytes; changes require generator/reference review, not adjustment to a decoder's current output.

`musepack-invalid-seek.mpc` is a malformed copy of `tone-sv8.mpc`: audio block power 14 plus seek-table delta 15 gives 29, outside the reference C decoder's positive signed-32-bit shift range. The SH CRC is recomputed and the encoded audio/packet extents remain unchanged. It must fail native admission before any C context opens; it is not a playable reference.
