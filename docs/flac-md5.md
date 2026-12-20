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

## Adding a missing signature

**Tools → Add Missing MD5 Signatures…** writes the signature into FLAC files whose STREAMINFO holds sixteen zero bytes. It is implemented in `flaccompagnon_services::flac_signature::add_missing_md5`, in this order:

1. The file must start with `fLaC` followed by a 34-byte STREAMINFO block (RFC 9639 §8.2); Ogg FLAC and files with a prefix are refused. A file with a non-zero signature is left untouched, even when that signature is wrong: a mismatch is evidence of damage and must stay visible.
2. The whole file goes through the same validating decoder as the check above, and the digest is computed over the same byte layout (`flaccompagnon_core::decode::compute_flac_md5`). Missing, repeated or truncated frames refuse the file instead of signing it.
3. If the file's size and modification time are unchanged, the 16 bytes at offset 26 are written in place and flushed to disk. Nothing else in the file moves, so tags, padding and the file size stay as they were.
4. The file is verified again against the new signature. If that fails, the zeros are written back and the file is reported as not signed.

The tests compare the written signature with an MD5 computed independently from the encoded integer samples, read it back with a second FLAC decoder (claxon), and check that signed, damaged, foreign and cancelled files keep every other byte.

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
