# FLAC MD5 integrity verification

The FLAC MD5 status checks whether decoded audio matches the signature stored in the FLAC `STREAMINFO` metadata block. It is an integrity check, not an analysis of recording quality, losslessness or provenance.

## Calculation

FLAC stores an MD5 of unencoded audio samples, not an MD5 of the `.flac` file bytes. During FlacCompagnon's fused FLAC decode pass, the app receives raw decoded integer samples and hashes the exact byte sequence required by the format: interleaved channels, each signed two's-complement sample encoded as `ceil(bits per sample / 8)` little-endian bytes. This avoids a float round trip and makes the successful comparison equivalent to the audio check performed by `flac -t`.

The same pass feeds the normal analysis, so MD5 verification does not require a second decode. Audio tags, cover art and container-byte changes do not enter this digest.

## Statuses

| Status                     | Meaning                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| `MD5 OK`                   | A stored signature was present and matched the decoded audio                                       |
| `MD5 MISMATCH`             | A stored signature did not match decoded audio; corruption or a non-conforming encoder is possible |
| `No MD5 signature`         | STREAMINFO contains the all-zero signature, so there is nothing to compare                         |
| `MD5 present (unverified)` | A signature exists but verification was disabled for this analysis                                 |
| `MD5 check error`          | The file could not be fully decoded for the check                                                  |

A mismatch concerns audio integrity. A file can have `MD5 OK` while its file-byte MD5 or CRC changes after retagging, and a file-byte checksum can match while its embedded FLAC signature is absent. FlacCompagnon exposes file fingerprints separately because the questions differ.

The preview and inspector show a green shield when the MD5 matches, and a red shield for a mismatch or a verification error. The tooltip distinguishes a mismatch from an incomplete check. No shield appears for an absent signature, an unverified signature or a track without an MD5 status.

Re-add the audio files with **FLAC MD5** enabled to verify a signature that a saved report only recorded as present. This also applies to reports created with the CLI's `--no-flac-md5` option.

For FLAC audio stored in Ogg, **Checks** and the PDF use the codec to identify whether the FLAC verification is available.

## Adding a missing signature

**Tools → Add Missing MD5 Signatures…** re-encodes native FLAC files whose STREAMINFO holds sixteen zero bytes. It operates on selected tracks, or on every unsigned FLAC in the list when there is no selection.

1. The file must start with `fLaC` followed by a 34-byte STREAMINFO block (RFC 9639 §8.2). A file with a nonzero signature is left untouched, including a file whose signature does not match.
2. Aède validates the complete source and re-encodes the original integer PCM at the same sample rate, channel order and bit depth. The reference encoder writes a new STREAMINFO MD5 and Aède compares it with the original PCM digest.
3. FlacCompagnon retains the metadata blocks, including tags, artwork and cuesheets. It also retains extended attributes and ACLs on macOS. It discards the old seek table because those offsets belong to the previous compressed frames. The compressed file size may change.
4. FlacCompagnon verifies the temporary file and confirms that the source is unchanged before replacing it atomically. Cancellation or failure before replacement preserves the original.

Tests compare decoded PCM with an independent FLAC decoder, check the computed signature, and verify that the encoded frames change while the tags are preserved.

## Limits and tests

The check applies only to FLAC. It authenticates neither the recording history nor losslessness: a perfectly intact FLAC can still contain a lossy transcode, an upsampled source or deliberately clipped material.

```sh
cargo test -p flaccompagnon-core decode::flac
cargo test -p flaccompagnon-core flac_md5
cargo test -p flaccompagnon-services flac_signature
```

For a manual independent comparison, run the reference FLAC verifier against a test file and compare its result with the app:

```sh
flac -t /path/to/file.flac
```

Reference: [RFC 9639, FLAC frame and sample representation](https://www.rfc-editor.org/rfc/rfc9639.html).

## Shared integrity-only entry point

`flaccompagnon_core::decode::verify_flac_md5(path, true)` is the reusable Rust operation for an explicit complete FLAC integrity test, without spectral measurements, fingerprints, audio output or source writes. Aède's album-check worker and the FlacCompagnon CLI use this entry point rather than selecting an installed `flac` executable. The native fused reader remains the ordinary path. Ogg/prefixed FLAC and explicitly unsupported native features, including the qualified 32-bit references, reuse the existing `aede-audio` original-integer validator. Decode/CRC corruption is not retried; only an explicit unsupported-feature admission selects the other reader. No MD5 packing algorithm is copied into a client or CLI. A zero reference still requires complete decoding and is reported as absent, never as a match.

Native and Ogg FLAC are selected by actual codec admission, including `.oga`/`.ogg` filenames. The ordinary supported native FLAC path keeps its fused analysis/hash pass. When a qualified 32-bit or Ogg source needs the shared original-integer verifier, combined signal analysis uses an additional verification pass; a failed checksum remains a failure. Signature-only inspection reports `Present` rather than claiming a match.
