# Shared minimal preview playback

The preview player uses the catalogue-independent `aede-audio` crate maintained in Aède, which reuses `aede-dsp` for required rate/channel adaptation. It has no Aède account, server, catalogue, listening history, normalization, EQ, crossfade or bit-perfect mode. The analysis decoder and original-integer measurements remain independent of device playback.

`core::decode::PcmStreamDecoder` remains a compatibility adapter over the shared progressive decoder. Ordinary analysis/CLI use enables decoding only, without the device or DSP dependencies. The whole-file PCM helper remains for explicit conversion/analysis workflows; preview playback never uses it.

The Tauri module is now a thin command/event adapter. A dedicated control thread owns the shared minimal player and emits throttled request-qualified position, level, natural completion and error events outside the audio callback. The decoder feeds a fixed half-second PCM ring, plus bounded packets/resampler blocks; no whole-track PCM cache or linear whole-file resampling fallback remains in playback. Natural decode EOF and device errors are distinct. Stop retires pending starts, and request identities suppress stale events. Stop commands retain their own generation, so a preempted sender cannot stop a later Play. Pause/resume/seek carry the exact displayed request ID from TypeScript through IPC and are queued before the blocking wait; a deferred control or error cannot affect a successor track.

Pause retains the stream without consuming samples; mute preserves volume. Explicit seek progressively discards the source prefix and preserves pause/gain. It replaces the stream rather than claiming instant/gapless seeking. Captured playback admission is checked between open/seek preparation stages and before replacement/resume; Stop or a newer Play prevents the prepared visit from being published. An already running filesystem/backend call may finish before cancellation is observed. Stop/seek waits for its cancelled decoder worker to retire, including a regular-file read already in progress; there is no promise to forcibly interrupt OS filesystem I/O. The callback performs no locking, allocation, logging or Tauri event emission.

## Development and publication

The native dev/build hooks and `npm run build:cli` automatically query the latest published stable Aède release, resolve its tag to a commit and update the shared workspace dependency and Cargo lockfile before fetching dependencies. Cargo resolves `aede-dsp` from the same source. The analysis core still enables decoding only; preview output keeps its minimal feature set. No adjacent Aède checkout or local Cargo patch is needed.

Each CI, docs or release workflow selects the stable release once and passes its tag/version/SHA to all compilation jobs through `AEDE_AUDIO_RELEASE`. The native hook reuses that selection, so a new Aède release arriving mid-workflow cannot split platform builds across sources. Network errors, moved tags, dirty cached sources and releases missing shared audio are explicit failures; no silent old-version fallback occurs. Build logs and `.audio-source/selection.json` retain the selected revision. This cache is ignored by Git and contains no runtime personal data. Failed dependency preparation restores the previous manifest and lockfile unless another writer changed them; concurrent edits are preserved and reported for review.

New runs, including reruns of an old App tag, deliberately use the latest stable Aède available at selection time. Raw Cargo commands alone use the existing locked source; run `node scripts/audio-source.mjs` first to refresh it. A working network connection is required for automatic preparation. The initial technical source tag remains a bootstrap pin, not an automatic-update candidate. Published Aède v0.6.1 predates the shared crates; publish the next stable Aède version before running these automated builds. Dependency preparation does not compile an App or certify native platform execution.

## Verification without the App

`cargo test -p flaccompagnon-core --locked --offline` includes the `native_preview` harness, which compiles the actual thin Tauri adapter against an inert event sink and runs its command-generation/input guards. Aède's `cargo test -p aede-audio --all-features --locked --offline` exercises the shared decoder, queue, format adaptation, callback consumption and cancellation with real temporary WAV fixtures and no device. App compilation, native event delivery and physical listening remain separate acceptance checks.

## Candidate native DSD input

The unpublished shared decoder adds uncompressed DSF/DFF DSD64/128 mono/stereo. Analysis and the Rust spectrogram builder consume wideband PCM at the one-bit source rate divided by eight, preserving ultrasonic evidence; the minimal device player separately selects low-pass-filtered 88.2 kHz listening PCM. This is converted PCM, not native DSD or DoP. No FFmpeg process is used for this admitted profile; the existing optional external path for other rates/layouts is retained. DST and SACD ISO remain unsupported. Files and tags stay unchanged. Metadata-only FLAC MD5 requests also recognize DSD content and leave FLAC integrity inapplicable, regardless of the extension. Public DSD decode and legacy visitation verify the supplied channel count and PCM rate against the actual DSD header before choosing or starting a decoder. The legacy visitor resolves a regular local input path before invoking FFmpeg and checks the actual float-WAV output format through the shared bounded header reader before passing samples to a sink. Cancellation is rechecked after header reads, at EOF and after process completion, so a late cancellation cannot become a successful completed visit. DSD conversion remains outside the services workflow; changing the extension cannot enable it accidentally. Full DSD analysis and spectrogram generation select the decoder by the actual signature, report incorrect extensions separately and check cancellation between bounded decode/filter steps. A cancelled full DSD analysis returns an error without publishing an authenticity badge or completed audio measurements; an already-cancelled request skips whole-file fingerprints as well. An OS read or an already-running fingerprint pass still cannot be forcibly interrupted.

Candidate cross-project checks use a temporary Cargo workspace with the candidate shared source, without replacing checked-in Git pins with local paths. The normal build still selects published stable Aède: publish that decoder source, refresh the shared selection, and publish FlacCompagnon before claiming installed applications have the capability. Fixture tests are not physical DAC/listening or real-library heuristic acceptance.

## Candidate native Opus input

The unpublished shared factory adds complete, known-length mono/stereo Opus (mapping family zero) to preview, full PCM analysis and Rust spectrograms. It reuses the safe libopus binding already used by the services encoder, with static native linking. No FFmpeg/FFprobe process is used for this profile. Pre-skip, exact final playable frames, informational input rate, channel order and normative header output gain are respected. Analysis derives Opus duration from its counted playable frames rather than retaining the demuxer's initial delay. Corrupt packets clear/retire the codec; truncated visits cannot complete successfully. Preview and spectral cancellation retain existing ownership admission. The PCM analysis visitor rechecks retirement after packet reads and codec calls, before passing samples to a sink; a pending cancellation cannot publish one more packet after blocking work. Opus export bitrate conversion is checked before creating audio output, so an oversized unsigned request cannot become a negative internal codec sentinel. The ordinary full-analysis initial PCM decode remains non-interruptible as documented; this does not add cancellation to that older API.

Unsupported multistream/unknown-length/nonzero-origin profiles remain explicit errors. Decoder seek uses the existing reopen/progressive pre-roll path. Native Opus export now encodes the algorithmic tail and records raw-frame granules before the exact final source-length-plus-pre-skip granule; round-trip tests cover short, packet-aligned and longer sources. The source files remain read-only; conversions write only the explicit destination. Aède's shared source must be published/refreshed in the coordinated order above before installed Apps gain these APIs. Candidate library tests do not establish native App or physical-device acceptance.

## Shared rate conversion for file exports

The services crate also enables the shared audio `dsp` feature for Opus and MP3 exports that need a rate change. It uses Aède's existing bandlimited `RateConverter`, without device output, normalization, EQ or a second resampling algorithm. High-rate sources are filtered before decimation: ultrasound must not fold into the audible band. The adapter processes bounded blocks, drains the filter once and preserves exactly `ceil(input frames × output rate / input rate)` frames and channel order. The explicit conversion workflow still holds whole-file PCM and its requested result in memory; this change is not a streaming-export redesign.

Conversion between different rates admits the common converter's 8–384 kHz, 1–32-channel profile; the Opus/MP3 encoders further admit only mono/stereo. Rates outside that conversion profile fail explicitly rather than falling back to unfiltered interpolation. An unchanged rate bypasses conversion. Cancellation retains the existing staged-export contract: decoding polls between packets; resampling/encoding currently finish their in-process call before the caller discards cancelled staging. They are not advertised as forcibly interruptible operations.

## Candidate ALAC configuration

The shared `codec_parameters` function supplies the codec clock, integer precision and a known speaker layout when an M4A demuxer omits ALAC channels. This avoids refusing valid files or treating the 48 kHz sample-entry placeholder as the actual clock of a 96 kHz stream. Analysis, spectral captions and preview use the same shared configuration; the original cookie and files remain unchanged. Real ALAC16 mono/44.1 kHz and ALAC24 stereo/96 kHz references cover exact samples in Aède and analysis precision/counted duration in FC. Existing declared layouts remain unchanged; explicit Apple layout cookies now qualify 3.0 through wide 7.1 with original PCM16/48 kHz ramps. Above stereo, the named layout is required; legacy cookies, unspecified discrete channels and native platform acceptance remain separate scopes.

This candidate API still needs coordinated Aède publication before standard client builds can use it. AAC uses the separate shared admission below; the existing optional Aède compatibility path is retained for unqualified profiles.

ALAC media durations may use ticks that differ from PCM frames. Analysis and spectral visitors use the shared `declared_pcm_frames` conversion for exact integer-clock counts; coarse or fractional durations are not treated as exact sample bounds. Analysis duration comes from counted PCM. The shared analysis/spectral visitor refuses both missing and excess frames whenever the ALAC media clock declares an exact PCM length; an excess packet is refused before it reaches a sink. Coarse-clock hints remain outside that exact PCM-bound rule. The shared codec separately tracks contiguous packet coverage in container ticks, and both ALAC EOF paths reject failed finalization. This catches an absent tail without rounding a 48 kHz media clock into the wrong 96 kHz PCM length. The same factory checks decoded PCM against each packet duration before publication, with no frame tolerance for an exact sample clock and at most one media tick for a rounded clock. A present packet with an inconsistent decoded length therefore fails in preview, analysis and spectral visits. These are structural completion checks, not a checksum. The original six-channel reference without a named layout remains header-only; the new explicitly described layouts decode natively for preview, analysis and spectrograms.

The shared factory turns unexpected codec unwinding into a terminal decoder error, without exposing old output or allowing Reset to revive the panicked instance. Full analysis and spectral visits therefore return an error for the malformed ALAC regression instead of unwinding to their caller. This is a decoder-state guard, not a checksum or a promise that every changed bit is detectable. Native platform and real-library acceptance remain separate.

## Candidate AAC-LC MP4 input

Preview, PCM analysis and native spectrograms now use Aède's common `probe_file`
and codec factory for qualified mono/stereo AAC-LC M4A. The original Symphonia
AAC decoder is reused. The shared adapter reads the explicit single-edit media
window, decodes priming for predictive history, removes only its declared PCM
prefix/tail and verifies packet timing/completion. No fixed encoder-delay value,
application volume, EQ or normalization is added. Analysis reports counted
playable duration; the known LC header inspector supplies actual channels/rate
without inventing source PCM precision.

Native admission requires the 1024-frame LC configuration, one audio track,
a reciprocal PCM media clock, a contiguous STTS timeline and one normal-speed
full-track edit. Coarse movie-clock rounding needs an unambiguous short final
STTS delta and a source end not exactly representable in movie time. A different
sample-accurate edit is refused by the full-track profile; it cannot silently
retain the uncropped duration. Missing/complex edits, HE/SBR/PS, PCE, broader layouts and other
profiles are not certified by this change. Aède retains optional compatibility
outside admission; FC keeps explicit native failures. Ordinary ADTS LC remains
native with coded duration because its original edit length is absent. Neither
metadata recognition nor implicit signalling establishes HE-AAC compatibility.

Independent generated AAC references cover mono/44.1 kHz, stereo/48 and 96 kHz,
short and rounded-clock tracks. Tests check exact frame counts, full analysis,
native spectral input, truncated tails and cancellation after packet reads.
The shared reader bounds header/packet work and restores the opened descriptor's
cursor; no encoded audio or artwork is loaded by its edit inspector. A cancelled
PCM visitor cannot publish a late packet, but a running OS read/codec call is not
forcibly interrupted. The older initial full-analysis PCM call remains
non-interruptible. Standard builds still require coordinated publication of
these candidate shared APIs; no local path dependency is checked in.

## Candidate additional spectral inputs

The unpublished common `aede-audio` reader now supplies WavPack PCM (integer, float and hybrid base), Musepack, single-stream Ogg/Speex and bounded historical/modern APE to `decode::visit_pcm`, and therefore to the existing two-pass Rust spectrogram engine. The App's minimal player can reuse that common reader. No format decoder is duplicated in FlacCompagnon. Source audio/tags remain read-only; native PCM visits check cancellation before/after codec work and never call a retired sink again.

This spectral adapter uses normalized floats. It does not replace the original-integer analysis paths, infer effective precision from float conversion or invent MD5 coverage. WavPack hybrid/Speex/Musepack retain unknown integer precision. Initial independent references cover integer/float/hybrid WavPack, SV8 Musepack, Speex NB/WB/UWB mono/stereo and APE 3.99 stereo PCM16; this is not blanket qualification of old APE, SV7, multichannel, correction files or arbitrary container versions. Speex returns coded PCM length and uses its standard codec enhancement; no original gapless trim is guessed.

See Aède's [native profiles, FFI safety, source provenance and platform/release limits](https://github.com/craft-and-code/aede/blob/main/docs/design/native-additional-codecs.md). The approved C libraries link statically only with decoding enabled; no codec executable or runtime download is required. Their redistribution notices are retained in `aede_audio::native::THIRD_PARTY_NOTICES` and the common crate's `THIRD_PARTY_NOTICES.txt`; include them with binary distributions when this candidate is published. The browser DSP-only build remains separate. The locked development source uses the full reviewed Aède revision recorded in Cargo.toml/Cargo.lock, matching Phémios. This makes the native APIs available to direct locked Cargo checks. Normal stable-release preparation and publication remain separate; a development revision is not a published release.

## Aligned source verification

Run `bash tools/check.sh --sources-only` to verify the locked source without preparing a new stable dependency or compiling an App/frontend bundle. This runs Markdown and bridge checks, Node behavior tests, TypeScript, Rust formatting, all non-App workspace tests (including the actual thin preview adapter), Clippy and Rustdoc. Available FFmpeg reference tests also run explicitly. The gate never calls the native dev/build hooks and leaves existing App artifacts untouched. Its command-recorder regressions ensure failures stop the gate and product build/preparation commands cannot enter this mode.

Aède can pin this repository's reviewed analysis/spectrogram commit while FlacCompagnon and Phémios share the same immutable audio source. The revisions form an acyclic source graph: the shared audio anchor precedes the FlacCompagnon commit, which precedes its Aède consumer. Different repository HEADs are expected; the manifest/lock source identities, rather than equal version labels, establish the tested graph. No sibling path is committed. Installed App, sidecar coherence, packaging, platform/hardware acceptance and publication remain separate from source verification.

The 2026-10-28 local source cycle passed 609 Rust cases (607 ordinary cases and both explicit FFmpeg references), 140 Node cases and the three gate guards, plus Markdown, bridge/types, formatting, Clippy and Rustdoc. No product App/frontend bundle or embedded engine was rebuilt. These results cover the locked source graph and the host fixtures; native platform/hardware and published-product acceptance remain separate.

### Historical APE

The aligned immutable shared-audio revision adds the explicitly approved static Monkey's Audio SDK 13.43 (BSD-3-Clause) below APE 3.99; the existing Rust backend remains from 3.99. FlacCompagnon reuses it for native preview, PCM visits and both spectral passes, with no copied codec implementation or external executable. Complete frames pass CRC before publication; optional historical headers/seek fields, wrappers and tag extents are bounded before SDK construction. Source bytes remain read-only and cancelled visits cannot publish again.

Shared independent stereo PCM16/seek evidence covers 3.80/3.88/3.89/3.91/3.92/3.94/3.97. Original synthetic 3.95/3.97 fixtures cover frame boundaries, exact counts, cancellation, preview and spectral CRC refusal here. Other precisions/compression levels and Windows/Linux/musl/hardware remain separate acceptance. C++11 is now required alongside C11 for decode-enabled builds; DSP-only/browser builds omit it. The shared licence notices include the SDK unchanged. No App/frontend bundle or embedded engine is rebuilt for this source alignment.

### Local portability and renderer qualification

The shared-source update corrects demonstrated Linux C11 WavPack declarations, Linux Speex generated types and Windows GNU WavPack intrinsic selection. The SDK/vendor algorithms remain unchanged. The actual shared native build and SDK/bridge link pass locally in cross compilation for Linux GNU/musl and Windows GNU, x64/ARM64; both musl probes are static. This does not establish native Windows/Linux execution or MSVC compatibility. See the [shared qualification record](https://github.com/craft-and-code/aede/blob/main/docs/design/native-audio-platform-validation.md).

A test-only three-consumer crate exercises this repository's actual progressive preview and spectral APIs alongside Aède playback and Phémios CUE, including exact old/modern APE PCM, seeks, CRC refusal and an empty-PATH child. Its two PNG cases call the existing shared Rust renderer, without an App or external decoder. Standard/large images are also displayed unchanged in Phémios's local result-panel preview. Native installed-App delivery and physical audio remain separate from these source tests.

## Imported additional formats and applicable analyses

The App and CLI now admit `.wv`, `.mpc`, `.mp+`, `.mpp`, `.spx` and `.ape`, including uppercase names and folder scans. The existing shared native readers serve preview, both PNG passes and a progressive signal-analysis pass; no codec algorithm, product dependency or external executable is added. Source signatures choose the reader, including tagged APE and incorrectly named files. Header clocks, channels, declared integer depth when known and counted complete-frame duration remain distinct from measurements. Musepack SV8 and the bounded shared profiles retain their existing qualification limits; admitting an extension does not certify every profile.

Applicable decoded-PCM measurements include spectral cutoff, stereo/phase/balance, HF stereo, clipping/true peak, loudness/range/peaks, dynamics, suspected impulses/dropouts and DC offset, subject to each meter's normal rate/window limits. File MD5/CRC32 still identify the original file bytes. The adapter exposes normalized `f32`, so effective original integer depth, the complete authenticity verdict/Hi-Res badge and FLAC audio MD5 remain unavailable for these profiles. It never rebuilds integer evidence from floats. Reports use the existing `analyses_run` coverage and explicit authenticity detail; unavailable cells display a dash. An explicit request containing only unavailable analyses returns header facts and empty measurement coverage, without executing other signal measurements.

CRC failures, malformed inputs and cancellation cannot publish completed signal measurements or a recovered prefix. Already-cancelled native requests skip fingerprints; a filesystem read already running remains non-interruptible. The new reader holds bounded codec blocks and running meters, without retaining whole-track PCM or invoking the lattice sweeps. Original files and tags remain untouched. Tests traverse actual import, preview, normal analysis, CLI JSON re-import with empty PATH, source labels, late CRC refusal, unknown precision and cancellation. No App rebuild, installed-device acceptance or push is implied.

## Native Opus multistream follow-up

The aligned shared source also decodes RFC 7845 family one with one through eight speakers using the explicitly approved owned FFI over the same static libopus. No FC codec implementation, dependency, subprocess or runtime download is added. Original distinct-speaker tones exercise each output position, exact counted duration, cancellation, full analysis and native spectrogram input with no FFmpeg argument. Chained/unknown-length input and unidentified/ambisonic mappings retain explicit boundaries. Source verification does not rebuild the App or qualify native Windows/Linux or physical output.

## Reviewed raw DSD and portability source

The locked shared-audio revision includes the reviewed original-bit DSD reader, optional DoP backends and native decoder corrections, including refusal of Musepack leading silence that leaves no playable samples. Its Linux ALSA dependency retains the shared hardware-observation methods within the same Git source. The exact development anchor is recorded in Cargo.toml/Cargo.lock and matches Phémios. FlacCompagnon's preview continues to use the existing listening PCM path; dependency alignment does not enable DoP controls in the App. Native platform execution, DAC acceptance and compatible stable publication remain separate from source-only verification.
