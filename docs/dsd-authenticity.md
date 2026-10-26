# DSD authenticity index

This page is retained as the DSD entry point. DSD has a container check and two separate spectral analyses, each documented independently:

- [DSD PCM-source detection](dsd-pcm-source.md): detects a PCM-like brick wall in decoded DSF/DFF content and can raise the `Upsampled` finding.
- [DSD heritage in high-resolution PCM](dsd-heritage.md): detects sigma-delta noise shaping in PCM at 96 kHz or above and can support the `Hi-Res (DSD source)` badge.

FlacCompagnon parses DSF and DFF headers natively, validating format markers, channel count and plausible DSD sample rate. It derives DSD64, DSD128, DSD256 and related labels from the one-bit rate. A valid header establishes container structure only; it does not establish audio provenance.

The published decoder uses FFmpeg to convert the one-bit stream to float PCM for content analysis. The analysis rate is normally the DSD rate divided by eight (352.8 kHz for DSD64), not the one-bit container rate. Without FFmpeg, header information remains available but content analysis is unavailable. DST-compressed DFF remains header-only, without a content verdict.

## Native decoder candidate

The candidate DSD64/128 mono/stereo path uses Aède's shared Rust decoder without FFmpeg. Measurements use its wideband profile (352.8/705.6 kHz PCM), independently of the 30 kHz listening low-pass. Its filter response differs from the legacy decoder: known synthetic signals verify level and ultrasonic preservation, but real-file detector comparisons remain required. See [shared audio and release ordering](shared-audio.md#candidate-native-dsd-input). Other existing DSD rates/layouts can still use the optional external decoder; this does not add DST or SACD ISO decoding.

### Structural admission before compatibility decoding

DSF metadata uses the shared Aède structural inspector, including the actual file size, padded channel blocks and declared source sample count. Structural inspection of higher clocks or standard multichannel layouts does not expand the native PCM decoding profile. DFF form/version inspection uses the same `aede_audio::dsd::read_dff_header` as the native reader. The required version chunk is unique and first, its main version is supported and its reserved bytes remain zero; sound properties must precede audio. Compatible minor additions remain readable. DFF metadata walks all outer chunks, including those after sound properties: an out-of-bounds audio chunk, compression/layout mismatch or incomplete uncompressed channel frame is rejected. DST remains header-only, without a content verdict.

An optional FFmpeg decoder recovering audio from a damaged container does not certify that container: invalid DSF/DFF extents fail before compatibility decoding and cannot receive a completed DSD badge.

The compatibility visitor checks the actual PCM rate, channels and exact expected frame count against the validated source: DSF valid bits and uncompressed DFF audio extents. A successful FFmpeg exit alone cannot certify complete audio. In particular, if a decoder omits a DSF's partial final byte, the operation fails explicitly instead of publishing completed measurements or a DSD badge. The native reader handles that partial byte directly. Cancellation is checked after pipe reads and before every sink publication, including the rest of an already buffered packet.

Header-only and unsupported-measurement paths recheck cancellation after structural inspection. A cancelled request cannot complete with an unverified DSD badge merely because no audio decoder was started.
