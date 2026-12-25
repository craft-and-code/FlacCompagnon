# Shared additional-codec input fixtures

The shared test signals come from Aède's `crates/aede-audio/tests/fixtures/native-extra`. The additional depth references below were generated for FlacCompagnon. All use synthetic PCM. The tests run without external executables.

- `track.wv`: existing generated stereo integer WavPack, 44,100 frames at 44.1 kHz.
- `ramp.ape`: original Phémios CUE ramp, APE 3.99 stereo PCM16, 132,300 frames at 44.1 kHz. Left `frame % 30001 - 15000`, right its negative.
- `tone-sv8.mpc`: official Musepack r475 encoder, 44,113 stereo frames at 44.1 kHz; distinct 997/2,711 Hz channels.
- `speex-{nb,wb,uwb}.spx`: official libspeex 1.2.1 public encoder APIs, original 997/2,711 Hz PCM16 inputs at 8/16/32 kHz, channels 1/2/2 and frames-per-packet 1/2/1. Counted coded lengths are 8,160/16,640/32,640; the original gapless window is not inferred.

Tests exercise actual complete-frame counts, properties, two-pass spectral input, cancellation between sink calls, unchanged source bytes and unknown integer precision for lossy codecs. `sha256.json` records the copied bytes; changes require generator/reference review, not adjustment to a decoder's current output.

`musepack-invalid-seek.mpc` is a malformed copy of `tone-sv8.mpc`: audio block power 14 plus seek-table delta 15 gives 29, outside the reference C decoder's positive signed-32-bit shift range. The SH CRC is recomputed and the encoded audio/packet extents remain unchanged. It must fail native admission before any C context opens; it is not a playable reference.

`silence-3950.ape` and `silence-3970.ape` are unchanged original shared historical-layout vectors, 882,000 stereo PCM16 frames at 44.1 kHz. Their canonical generator requires both SDK 13.43 and independent FFmpeg to reproduce all-zero PCM. These tests cover preview, analysis, digital silence, cancellation and CRC refusal.

`float32.wv` (80 mono frames at 8 kHz) and `hybrid-lossy.wv` (512 stereo frames at 44.1 kHz) are the unchanged shared decoder references from the same canonical directory. Both keep unknown original integer precision. Their canonical generation and independent PCM references remain in Aède; their copied-file hashes are included here.

## Integer depth references

The 96 kHz WAV inputs are mono unless specified. They were encoded with FLAC 1.5.0 (`--no-padding`), Monkey's Audio SDK 13.43 (`CompressFile`, level 2000) and WavPack 5.9.0 (default lossless).

- `padded24.{ape,flac,wv}` contains the integers −1024 through 1023 multiplied by 256 in signed PCM24. Exactly eight low bits are unused.
- `last32.{ape,flac,wv}` contains 256 copies of 2³⁰ followed by 2³⁰ + 1 in signed PCM32. The final code uses all 32 bits and would disappear in single precision.
- `stereo32-wide.{ape,flac,wv}` contains 256 stereo PCM32 frames. The left sample is `1073741825 - i` for frame indices 0 through 255 and the right sample is its negative. The difference crosses the signed 32-bit boundary. The APE file is the original Aède regression fixture.
- `valid24.wv` contains −1024 through 1023 in a WAVEFORMATEXTENSIBLE file with 24 valid bits left-aligned in 32 storage bits. Its declared and effective precision are both 24 bits.
- `alternating24.{ape,flac,wv}` alternates +7,800,001 and −7,800,001 for 2,048 samples. These valid PCM24 peaks used to overflow the APE predictor in development builds. Aède also checks the same APE file against every original sample.
