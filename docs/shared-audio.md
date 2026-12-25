# Shared preview playback

The preview player uses the catalogue-independent `aede-audio` crate maintained in Aède, which reuses `aede-dsp` for required rate/channel adaptation. PCM is the default. Explicit DoP output reuses the shared dedicated CoreAudio, WASAPI exclusive and ALSA hardware backends for admitted DSF/DFF DSD64/128 mono/stereo. The preview has no Aède account, server, catalogue or listening history. The desktop footer exposes transport, volume and output routing. It opens ordinary PCM preview with the default profile and retains previously saved profile data for compatibility. Software transport is not physical DAC bit-identity certification. The analysis decoder and original-integer measurements remain independent of device playback.

`core::decode::PcmStreamDecoder` remains a compatibility adapter over the shared progressive decoder. Ordinary analysis/CLI use enables decoding only, without the device or DSP dependencies. The whole-file PCM helper remains for explicit conversion/analysis workflows; preview playback never uses it.

The Tauri module is now a thin command/event adapter. A dedicated control thread owns the shared minimal player and emits throttled request-qualified position, level, natural completion and error events outside the audio callback. The decoder feeds the shared bounded PCM ring (configurable through the rendering profile), plus bounded packets/resampler blocks; no whole-track PCM cache or linear whole-file resampling fallback remains in playback. Natural decode EOF and device errors are distinct. Stop retires pending starts, and request identities suppress stale events. Stop commands retain their own generation, so a preempted sender cannot stop a later Play. Play, Stop, pause/resume and seek queue synchronously from IPC; an async command task cannot let a later Stop overtake an uncaptured Play. Controls carry the displayed request ID, so a deferred control or error cannot affect a successor track. The Play response acknowledges queueing; a request-qualified `playback://started` event publishes the actual opened transport. Listeners and retained native gain are ready before the first Play; terminal events arriving before its acknowledgement are retained instead of leaving a silent playing row.

Pause retains the stream without consuming samples; mute preserves volume. Seeking can start at a native FLAC packet or decode and discard the prefix. The player prefills the replacement queue within a bounded wait and preserves pause and gain. It replaces the stream rather than claiming instant/gapless seeking. Captured playback admission is checked between open/seek preparation stages and before replacement/resume; Stop or a newer Play prevents the prepared visit from being published. An already running filesystem/backend call may finish before cancellation is observed. Opening, seek and final-close failures use the same request-qualified error reporting. A native operation or restoration error that finishes after a newer Play/Stop remains visible through the cleanup-error event, even if the old request has not yet observed an admission rejection. Ordinary supersession stays quiet; an old failure cannot replace the successor's playback status. Stop/seek waits for its cancelled decoder worker to retire, including a regular-file read already in progress; there is no promise to forcibly interrupt OS filesystem I/O. The callback performs no locking, allocation, logging or Tauri event emission.

Automatic PCM preview prefers the decoded source rate. If the device cannot open that rate, the player can retry at the device default and resample. Stop or a newer Play cancels the retry. An explicit profile rate remains mandatory. The playback event reports the actual source and output rates after opening and after a seek.

## Development and publication

Native dev/build hooks and `npm run build:cli` verify the immutable Aède revision already checked into `Cargo.toml` and `Cargo.lock`. Both `aede-audio` and `aede-dsp` must resolve to that same Git source. Verification performs no release lookup, network request or file mutation. Cargo fetches missing locked dependencies normally; cached builds can use `--offline`. The analysis core still enables decoding only; unprofiled preview output keeps its existing behavior; optional DSP preview enables the shared `profiles-json` contract. No adjacent Aède checkout or local Cargo patch is required for ordinary builds.

CI, documentation, release builds and reruns use the source graph reviewed in their FlacCompagnon commit. Publishing another Aède release cannot change an old App tag's dependency selection. The Phémios UI is independently supplied as the tracked `vendor/phemios-ui` snapshot with source hashes; Storybook and the sibling checkout are not build prerequisites.

Updating the shared source is explicit: `npm run audio:prepare` queries the latest published stable Aède release, resolves its tag to a commit and prepares the manifest/lock update. Review the resulting diff, validate all consumers and commit the intended graph together. The command still accepts an exact `AEDE_AUDIO_RELEASE` selection for coordinated updates. Network errors, moved tags, dirty cached sources and releases missing shared audio remain explicit failures. Failed preparation restores the previous files unless another writer changed them. `.audio-source/selection.json` records the update's selection; it does not override the checked-in pin during a build.

The previous automatic hook could replace a reviewed development revision at every startup or rebuild. The stable Aède v0.7.5 source contains shared audio but predates APIs now used here, including the `dop-alsa` feature. Selecting it instead of the checked-in revision fails Cargo dependency resolution. Ordinary compilation no longer depends on publishing a new Aède release first. A development pin is still not a published stable release. Dependency preparation neither compiles an App nor certifies native platform execution.

## Recoverable output notifications

The shared [audio-xrun-fix-2026-10-29 source anchor](https://github.com/craft-and-code/aede/tree/audio-xrun-fix-2026-10-29) includes the minimal player's CPAL `Xrun` correction on the previously reviewed audio base. A missed driver deadline leaves the queued audio and consumed-frame clock available for continued playback. Non-recoverable device or stream failures still retire playback, and a later `Xrun` cannot clear that failure. The callback retains its allocation-free, lock-free behavior. Shared regression tests exercise continued source consumption and permanent device-error retirement.

Ordinary Tauri and CLI builds fetch this correction through the immutable Aède revision in `Cargo.toml` and `Cargo.lock`. The decoder, DSP and Linux ALSA binding resolve to that same Git source. Local Cargo overrides, modified Cargo caches and a separate acceptance workspace are no longer part of the build procedure.

## Verification without the App

`cargo test -p flaccompagnon-core --locked --offline` includes the `native_preview` harness, which compiles the actual thin Tauri adapter against an inert event sink and runs its command-generation/input guards. Aède's `cargo test -p aede-audio --all-features --locked --offline` exercises the shared decoder, queue, format adaptation, callback consumption and cancellation with real temporary WAV fixtures and no device. App compilation, native event delivery and physical listening remain separate acceptance checks.

## Candidate native DSD input

The initial unpublished shared decoder added uncompressed DSF/DFF DSD64/128 mono/stereo. Analysis and the Rust spectrogram builder consume wideband PCM at the one-bit source rate divided by eight, preserving ultrasonic evidence; the default PCM player separately selects low-pass-filtered 88.2 kHz listening PCM. This default is converted PCM; explicit DoP uses the original-bit route below. No FFmpeg process is used for this admitted profile; the existing optional external path for other rates/layouts is retained. Native DST and SACD ISO now follow the expanded [disc analysis contract](#native-disc-analysis-and-shared-waveforms) below. Files and tags stay unchanged. Metadata-only FLAC MD5 requests also recognize DSD content and leave FLAC integrity inapplicable, regardless of the extension. Public DSD decode and legacy visitation verify the supplied channel count and PCM rate against the actual DSD header before choosing or starting a decoder. The legacy visitor resolves a regular local input path before invoking FFmpeg and checks the actual float-WAV output format through the shared bounded header reader before passing samples to a sink. Cancellation is rechecked after header reads, at EOF and after process completion, so a late cancellation cannot become a successful completed visit. DSD conversion remains outside the services workflow; changing the extension cannot enable it accidentally. Full DSD analysis and spectrogram generation select the decoder by the actual signature, report incorrect extensions separately and check cancellation between bounded decode/filter steps. A cancelled full DSD analysis returns an error without publishing an authenticity badge or completed audio measurements; an already-cancelled request skips whole-file fingerprints as well. An OS read or an already-running fingerprint pass still cannot be forcibly interrupted.

Candidate cross-project checks use a temporary Cargo workspace with the candidate shared source, without replacing checked-in Git pins with local paths. The normal build uses its checked-in revision: publish and pin the intended decoder source, then publish FlacCompagnon before claiming installed applications have the capability. Fixture tests are not physical DAC/listening or real-library heuristic acceptance.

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

This profile refuses the M4A files that current encoders write by default
(measured 2026-12-20 with FFmpeg 9.1 and macOS `afconvert`; the files and
their boxes are described below):

| Encoder                    | MP4 timing                                                                                   | Error                                        |
| -------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------- |
| FFmpeg 9.1 `-c:a aac`      | edit of the exact source length from media time 1024; every STTS delta is a full 1024 frames | `AAC requires one explicit full-track edit…` |
| FFmpeg 9.1 `-c:a aac_at`   | edit from 2112; a short STTS delta before the final full one                                 | same                                         |
| `afconvert -f m4af -d aac` | no `edts`; priming and length only in the `iTunSMPB` tag                                     | `missing AAC MP4 timing header`              |

The FFmpeg 9.1 case also reaches this repository's own fixtures: stream-copying
`native-aac/stereo48.m4a` with FFmpeg 9.1 keeps its packets and its
48013-frame edit but rewrites STTS as 48 full deltas, and the copy is refused.
The edit then ends inside the final coded packet, so it is a sample-accurate
crop in this profile's terms. The profile refuses it on purpose (see the
`sample_accurate_aac_crop_cannot_be_reported_as_the_original_duration` test)
instead of reporting the uncropped STTS length. Admitting these files belongs
in Aède's single-edit reader. It would trim the final packet to the edit's end
when the movie clock is the PCM clock and that end falls inside the last coded
packet. `iTunSMPB`-only files would need a separate metadata timing source.
FlacCompagnon does not loosen the rule locally.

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

The spectrogram consumes normalized samples. Integer analysis uses the [native measurement path](#imported-additional-formats-and-applicable-analyses). WavPack hybrid base streams and Musepack retain unknown original integer precision. The tested profiles cover specific codec versions and channel layouts.

See Aède's [native profiles, FFI safety, source provenance and platform/release limits](https://github.com/craft-and-code/aede/blob/main/docs/design/native-additional-codecs.md). The approved C libraries link statically only with decoding enabled; no codec executable or runtime download is required. Their redistribution notices are retained in `aede_audio::native::THIRD_PARTY_NOTICES` and the common crate's `THIRD_PARTY_NOTICES.txt`; include them with binary distributions when this candidate is published. The browser DSP-only build remains separate. The locked development source uses the full reviewed Aède revision recorded in Cargo.toml/Cargo.lock, matching Phémios. This makes the native APIs available to direct locked Cargo checks. Normal stable-release preparation and publication remain separate; a development revision is not a published release.

## Aligned source verification

Run `bash tools/check.sh --sources-only` to verify the locked source without preparing a new stable dependency or compiling an App/frontend bundle. This runs Markdown and bridge checks, Node behavior tests, TypeScript, Rust formatting, all non-App workspace tests (including the actual thin preview adapter), Clippy and Rustdoc. Available FFmpeg reference tests also run explicitly. The gate never calls the native dev/build hooks and leaves existing App artifacts untouched. Its command-recorder regressions ensure failures stop the gate and product build/preparation commands cannot enter this mode.

Aède can pin this repository's reviewed analysis/spectrogram commit while FlacCompagnon and Phémios share the same immutable audio source. The revisions form an acyclic source graph: the shared audio anchor precedes the FlacCompagnon commit, which precedes its Aède consumer. Different repository HEADs are expected; the manifest/lock source identities, rather than equal version labels, establish the tested graph. No sibling path is committed. Installed App, sidecar coherence, packaging, platform/hardware acceptance and publication remain separate from source verification.

The 2026-10-28 local source cycle passed 609 Rust cases (607 ordinary cases and both explicit FFmpeg references), 140 Node cases and the three gate guards, plus Markdown, bridge/types, formatting, Clippy and Rustdoc. No product App/frontend bundle or embedded engine was rebuilt. These results cover the locked source graph and the host fixtures; native platform/hardware and published-product acceptance remain separate.

### Historical APE

The shared reader uses the static Monkey's Audio SDK 13.43 (BSD-3-Clause) below APE 3.99 and for modern PCM24, stereo PCM32, multichannel, floating-point, signed 8-bit and big-endian files. Other current mono/stereo files use the Rust decoder. FlacCompagnon reuses this reader for native preview, PCM visits and both spectral passes. Complete frames pass CRC before publication. The reader bounds historical headers, seek fields, wrappers and tags before SDK construction. Source bytes remain read-only and cancelled visits cannot publish again.

Shared independent stereo PCM16/seek evidence covers 3.80/3.88/3.89/3.91/3.92/3.94/3.97. Original synthetic 3.95/3.97 fixtures cover frame boundaries, exact counts, cancellation, preview and spectral CRC refusal here. Other precisions/compression levels and Windows/Linux/musl/hardware remain separate acceptance. C++11 is now required alongside C11 for decode-enabled builds; DSP-only/browser builds omit it. The shared licence notices include the SDK unchanged. No App/frontend bundle or embedded engine is rebuilt for this source alignment.

### Local portability and renderer qualification

The shared-source update corrects demonstrated Linux C11 WavPack declarations, Linux Speex generated types and Windows GNU WavPack intrinsic selection. The SDK/vendor algorithms remain unchanged. The actual shared native build and SDK/bridge link pass locally in cross compilation for Linux GNU/musl and Windows GNU, x64/ARM64; both musl probes are static. This does not establish native Windows/Linux execution or MSVC compatibility. See the [shared qualification record](https://github.com/craft-and-code/aede/blob/main/docs/design/native-audio-platform-validation.md).

A test-only three-consumer crate exercises this repository's actual progressive preview and spectral APIs alongside Aède playback and Phémios CUE, including exact old/modern APE PCM, seeks, CRC refusal and an empty-PATH child. Its two PNG cases call the existing shared Rust renderer, without an App or external decoder. Standard/large images are also displayed unchanged in Phémios's local result-panel preview. Native installed-App delivery and physical audio remain separate from these source tests.

## Imported additional formats and applicable analyses

The App and CLI now admit `.wv`, `.mpc`, `.mp+`, `.mpp` and `.ape`, including uppercase names and folder scans. The existing shared native readers serve preview, both PNG passes and a progressive signal-analysis pass; no codec algorithm, product dependency or external executable is added. Source signatures choose the reader, including tagged APE and incorrectly named files. Header clocks, channels, declared integer depth when known and counted complete-frame duration remain distinct from measurements. Musepack SV8 and the bounded shared profiles retain their existing qualification limits; admitting an extension does not certify every profile.

Applicable decoded-PCM measurements include spectral cutoff, stereo/phase/balance, HF stereo, clipping/true peak, loudness/range/peaks, dynamics, suspected impulses/dropouts and DC offset. File MD5/CRC32 identify the original bytes. FLAC audio MD5 applies only to FLAC.

For integer APE and lossless integer WavPack, the reader supplies a declared width and exact power-of-two normalization in `f64`. The analysis adapter removes any WavPack storage padding and validates each signed code before converting the signal to `f32`. The original precision feeds the same bit-depth and upscaling measurements as FLAC. Upsampling runs above 48 kHz. At 32, 44.1 and 48 kHz, the MP3/AAC signature search decodes the track again and holds its samples for the sweep. The normal minimum duration, digital silence and Hi-Res rules apply.

Floating-point APE and WavPack, a standalone hybrid WavPack stream and Musepack keep signal-only coverage. No correction file is attached automatically. A depth-only request on an unsupported profile returns header facts with empty measurement coverage. Reports track the checks in `analyses_run`. Adding a file again refreshes a saved row that lacks a requested check.

CRC errors, incomplete integer samples and cancellation prevent publication of a completed verdict. Import, the shared signal reader and CLI JSON re-import are tested without external codecs. Matched FLAC, APE and WavPack fixtures in `core/tests/fixtures/native-extra` include padded 24-bit audio and a 32-bit track whose last sample alone uses the lowest bit.

[Aède decodes 24-bit APE through the SDK](https://github.com/craft-and-code/aede/commit/2b6a578728de2f03fbae0de0d60f4c01026de72a) in development and release builds. The previous Rust predictor could overflow on valid peaks with arithmetic checks enabled. FlacCompagnon's development builds keep overflow checks enabled. The `alternating24` regression compares all 2,048 samples with the source values and checks the analysis against FLAC and WavPack. A damaged frame still stops the analysis.

The difference between two valid stereo PCM32 samples can require 33 bits even when neither channel clips. Crossing that boundary within a frame could cause a false checksum error. [Aède's stereo PCM32 fix](https://github.com/craft-and-code/aede/commit/59336c350e0859ab140d94a9c38e1e416f569574) selects the SDK before decoding and keeps the frame integrity checks. The `stereo32-wide` regression uses 256 frames at 96 kHz with left sample `1073741825 - i` and its negative on the right. Aède checks every sample against that formula. FlacCompagnon compares the depth evidence and verdict with FLAC and WavPack, and rejects a damaged copy.

## Native Opus multistream follow-up

The aligned shared source also decodes RFC 7845 family one with one through eight speakers using the explicitly approved owned FFI over the same static libopus. No FC codec implementation, dependency, subprocess or runtime download is added. Original distinct-speaker tones exercise each output position, exact counted duration, cancellation, full analysis and native spectrogram input with no FFmpeg argument. Chained/unknown-length input and unidentified/ambisonic mappings retain explicit boundaries. Source verification does not rebuild the App or qualify native Windows/Linux or physical output.

## Reviewed raw DSD and portability source

The locked shared-audio revision includes the reviewed original-bit DSD reader, optional DoP backends and native decoder corrections, including refusal of Musepack leading silence that leaves no playable samples. Its Linux ALSA dependency retains the shared hardware-observation methods within the same Git source. The exact development anchor is recorded in Cargo.toml/Cargo.lock and matches Phémios. FlacCompagnon's preview continues to use the existing listening PCM path; dependency alignment does not enable DoP controls in the App. Native platform execution, DAC acceptance and compatible stable publication remain separate from source-only verification.

## Explicit native DoP preview

The footer's **Playback output** defaults to **PCM (DSD converted)**. **Original DSD (DoP)** requires an explicit native DAC selection and the user's declaration that the DAC supports DoP. Endpoint enumeration and PCM rate support do not establish that capability. Unsupported sources, missing/disappeared DACs and refused integer/exclusive formats return an error without PCM fallback. Only admitted uncompressed DSF/DFF DSD64/128 mono/stereo is eligible. Source files and analysis PCM remain unchanged.

Native output is prepared paused and muted before any original programme word can reach its callback. The controller applies the latest retained mute, emits actual transport metadata and resumes only for the admitted request. DoP mute uses framed DSD silence; the PCM volume is retained but never multiplies DoP carrier words. The UI removes the software volume slider and PCM level meter for actual DoP output. Set the DAC's hardware level before Play. Desired settings apply at the next track start; changing them does not relabel the current transport. Pause, source-relative seek, Stop, natural completion and route restoration stay with the same serial native owner. Cleanup failure is an error, never automatic natural queue advancement.

A single selection hidden by the display filter cannot start a hidden track; an empty displayed queue disables the footer Play. Opening tracks remain visible and cancellable. The retained native volume/mute is restored after a WebView reload, without resetting it to full scale; a delayed gain read cannot undo a newer user edit. The hook regression fixture executes the shipped lifecycle callbacks with controlled IPC/event delivery, and the native-preview harness compiles the actual adapter without building Tauri. These source checks do not certify live event delivery, native App packaging, DAC recognition or physical bit identity.

## Native disc analysis and shared waveforms

The immutable source anchor now includes the existing native DST and SACD readers. Core analysis, spectrograms and peak envelopes reuse them without copying parsing, decompression or DSD filtering. Analyses use the wideband measurement profile, never the listening low-pass. App/CLI admission includes SACD `.iso` files and retains the complete preferred programme; whole-image fingerprints are not per-track hashes. The shared waveform/spectral APIs also accept revalidated track selections, preserving their exact frame counts without extraction.

`flaccompagnon_core::waveform::Envelope` owns the bounded source-sample envelope used by Aède. Standalone envelopes preserve over-full-scale values; a client can clamp its display projection without treating it as a measurement. The original million-frame envelope regression moved intact into the shared crate. Waveform and spectral file adapters share source-identity checks and complete two-pass PCM visitation. Native content rows have explicit provenance; old header-only DSD rows remain readable but cannot supply current automatic measurements. Lossless/DST admission does not invent original PCM bit depth or FLAC MD5 applicability. For admitted native DST profiles, metadata inspection uses the shared bounded frame inventory for exact duration and rejects inconsistent frame counts without decoding audio. Other profiles retain their existing header-only compatibility inspection and unknown duration until an external decode succeeds. Noncanonical DSD clocks retain their exact Hz label instead of a rounded speed grade.

Speex was withdrawn from the shared native reader before this alignment. `.spx` files are no longer advertised or admitted here; retained fixtures exercise explicit refusal rather than a fabricated successful analysis. Bundled native notices match the selected shared source.

## Shared DSP preview profiles

The profile integration below describes the earlier player. The current FlacCompagnon toolbar sends only the selected audio output settings. Album measurements remain available in saved analysis reports.

The reviewed shared source is the immutable Aède revision recorded in the root Cargo manifest and lockfile. These commits are local until explicitly pushed; rebuilding uses the retained source rather than silently selecting a newer release.

Preview accepts one optional opaque Aède JSON profile through `OutputSettings::profile_json`. Parsing, bounds, version migration, preamp/tone/headroom, resampling, equalizer, convolution, crossfeed, final protection and causal-tail handling belong to `aede-audio::playback`, not to this App. The Rust preview adapter supplies source identity and current analysis evidence, and `MinimalPlayer::open_profile_admitted` uses the same session as Aède's CLI. Its local volume is applied once before protection; native mute remains immediate. The default without a profile preserves the existing volume/mute preview.

The shared `ProfileEditor` comes from the canonical Phémios UI snapshot. It accepts a complete document, validates it through one native operation and applies it to subsequent tracks. Native validation supplies the neutral template, so defaults/filter rules are not copied into this App. Settings persist using the existing local preview-output storage. Source analyses, spectrograms, waveforms and reports always use original decoded samples, independently of preview effects.

Track normalization requires current source metadata, compatible decoder provenance and requested loudness coverage. Peak evidence is used only when clipping/true-peak analysis was requested. Stale or missing normalization evidence is refused; incomplete peak evidence falls back to the shared conservative reserve. Album normalization now measures the entire playback selection captured at Play using Aède’s shared programme reader/cache. Users select all album members before starting; no metadata guess or directory scan opens extra files. The same gated LUFS and maximum programme peak determine every member’s gain, rather than averaging report LUFS or adapting gain separately per track. DoP rejects requested PCM operations before opening a device; it never silently falls back to PCM.

The full source-only gate passed on 2026-10-30: Rust/decoder tests, Clippy/Rustdoc, frontend tests, TypeScript, Markdown and native command checks. Native adapter cargo check also passed without producing an App. No App, frontend bundle, packaged CLI or embedded engine is rebuilt by this work.

### Measured album preparation

`OutputSettings::album_programme` is a transient snapshot of the frozen playback queue; it is never persisted as a guessed album or reconstructed from later filters. The control thread owns one `ProgrammeCache`. The first album start progressively decodes original listening PCM before opening output. The existing opening/Stop/Next request ownership cancels obsolete preparation. Later members reuse only the same ordered programme with unchanged precise file identities. The existing track-analysis path remains unchanged; album preparation does not require prior track reports and never writes tags, source files or analysis results.

The active PCM session retains immutable programme evidence. Source changes in any member invalidate reuse and are refused before playback/seek can retain the old gain. Failed/truncated decoding, missing members, cancellation and silence never produce a partial or invented album measurement. All DSP and measurement/gain rules belong to Aède; this adapter only captures selection and renderer ownership.

The measured-album integration passed the complete source-only gate and locked native cargo check on 2026-10-30, including the frozen-selection and shared gain/evidence regressions. No App or embedded engine was rebuilt.

## Album evidence freshness review

The SDK now includes supplemental platform file-revision evidence alongside size and precise mtime. Unix change time detects in-place sample edits even when the original mtime is restored; device/inode evidence also distinguishes file replacements. Other platforms retain creation-time evidence where available. These are metadata checks, not content hashes. The existing preview regression now exercises a same-size, preserved-mtime edit in another album member: the old proof is refused and preparation computes fresh shared gain. The cache and admission rules remain entirely in Aède. No App, frontend bundle or embedded engine is rebuilt.

The complete source-only gate and locked native cargo check passed on 2026-10-30 against the immutable shared revision, including all 23 native-preview contracts. App compilation, packaging and hardware acceptance remain separate.

## Shared local DSP presets

The shared `PresetLibrary` UI/controller is the canonical Phémios source snapshot. One native `playback_presets` operation delegates to `aede_audio::playback::PresetStore`; no local preset parser, mutation policy or filesystem implementation is introduced. All three consumers use the same private local-user directory. Built-in read-only templates, named save/replace/duplicate/rename/delete, portable import/export with inline IR and source attribution, bounds and optimistic conflicts are owned by Aède. The selector requires explicit application, retains the complete opaque document and retires delayed replies when output/profile intent changes. Existing preview-output preferences retain the selected document for subsequent starts. Browsing/importing/exporting a library does not change playback or original analyses. No account or network access is needed. The complete source-only gate and locked native cargo check passed on 2026-10-30, including native preview contracts, frontend tests and shared-source provenance checks. Apps remain unbuilt.

FlacCompagnon file analyses remain preferred input where valid track evidence is available. Current file reports do not export a whole ordered-album loudness result. Album-normalized preview therefore uses the shared runtime programme measurement; persisting/exporting attributed album evidence for Aède reuse is a separate report integration, never an average of track LUFS.

## AutoEq and point-operation source integration

Preview now uses the same optional generic profile `operation` as Phémios. `PlaybackProfile::editor_reply` owns dispatch and validation in Aède, including local AutoEq import and parameter-space handle edits. The host neither parses correction files nor designs or evaluates filters. Imported attribution and immutable original controls remain in the complete shared profile; the legacy telemetry projection remains small. The native bridge still opens no audio for inspection or edit previews. No product App is rebuilt.

## Explicit AutoEq catalogue

The native profile bridge now delegates to `aede-autoeq::editor_reply`. Its optional `network` feature reuses the approved `ureq` 3.4 client; no HTTP client, index parser, download URL policy, cache or importer is reimplemented in this App. Normal profile inspection remains pure. Only explicit catalogue search/refresh or prepared-profile download can contact the pinned official source. Cached data is shared with Aède and Phémios and remains usable offline. Download previews still require explicit Apply, and the shared SDK enforces channel/IR consent and actual output-clock admission.

## Advanced output inspection and generated PCM

The shared profile editor now includes advanced crossfeed cutoff/feed attenuation/linked or manual compensation and three recipes, protection settings and actual rate-adapted IR summary/envelope/frequency response. The generic profile bridge remains the only effect-edit command; complete-profile import can carry a portable IR. Edits remain a draft until Apply and take effect at the next output opening.

The SDK minimal-player worker exposes generated-PCM observations without callback locks or IPC. The existing owner-scoped level event carries the shared optional feedback document, serialized by Aède. The canonical observer/hook handles parsing, late subscriptions, owner replacement and pause/DoP retirement. RMS uses a 100 ms exponential window; sample/true peaks and maximum reduction accumulate since opening. Displayed local source gain includes locally resolved normalization, preamp and preventive attenuation; server-applied gain is never applied twice. Produced PCM can lead listening by the queue depth; the counters do not measure DAC latency or modify analysis reports. No App or embedded engine is rebuilt.

## Original integer preview

Select **Original integer PCM (macOS USB)** and an explicit `coreaudio:<UID>` output. Native FLAC/RIFF PCM WAV 16/24/32-bit mono/stereo playback uses Aède's `integer_output::FilePlayer`, shared progressive integer decoder, strict i32 queue, prefill and native lifecycle. The app provides only captured source/owner controls and UI events. No sample conversion, transport proof or native callback is copied into FlacCompagnon. Source files and analysis settings are not changed.

The initial native backend admits exclusive signed-integer USB CoreAudio at the original rate/channel association and sufficient effective precision. DSP, software volume/mute, resampling, dither and crossfade are absent; incompatible routes fail without float fallback. Playback settings and explicitly selected presets remain distinct from analysis. Ordinary PCM and explicit DoP keep their existing APIs. Source tests and native metadata checks do not rebuild Apps or embedded engines, and do not qualify hardware. Real device/load/restoration trials and suitable digital capture at a named physical output remain pending.

## Crossfeed timing and estimated EQ level

The canonical editor forwards optional 0–2,000 µs opposite-ear delay, 6/12/24 dB/octave head shadow and fixed stereo-linked EQ compensation through the shared profile operation. The Aède SDK prepares coefficients, fractional-sample delay, causal tails, bounds and a bounded ±12 dB pink-response energy estimate; no DSP formula is implemented here. Old profiles keep zero extra delay, legacy 6 dB/octave response and compensation off. Source/album loudness is unchanged; protection can prevent the estimated match, and programme perceived loudness is not guaranteed by this model. Original integer/DoP routes exclude modifying effects.

AutoEq headphone corrections can already be searched/downloaded or imported, previewed, then saved in the shared local preset library with their attribution and all retained controls. Guided magnitude correction and source-channel processing are described below; multichannel hardware output remains separate. Source verification leaves the App and embedded engine unbuilt.

## Guided room correction and source-channel preview

The optional shared Aède capture service now owns explicit microphone/output selection, bounded four-second 48 kHz acquisition and cancellation. The native adapter waits for music output cleanup before capture and refuses new Play while measurement owns the process service. macOS microphone usage is declared for the next App build. The common editor imports Hz/dB text or uses the microphone result, previews measured/target/predicted magnitude and retains a draft until Apply. Relative-magnitude PEQ, target smoothing/cut/boost/null policy and saved measurement evidence all live in Aède. No absolute SPL, room impulse response, phase inversion or acoustic latency is claimed. Permission/device/acoustic acceptance requires hardware and a rebuilt App later.

`MinimalPlayer` uses the shared session's optional source-channel stage before stereo downmix, with exact speaker-mask admission, matrix, gain/polarity, fractional delay, EQ and mono IR. SDK source-attribution logic excludes causal tails from original listening time and drains them once. The source-channel stage feeds the negotiated output described in [native speaker output](#native-speaker-output-through-eight-channels); bass management remains separate. A mismatching source layout fails instead of silently bypassing controls. Original-bit routes refuse active processing. Analyses, album loudness and integrity continue to use original decoder samples. Portable profiles/presets retain these controls through the same opaque bridge; no analysis or DSP algorithm is duplicated here.

Capture cancellation is scoped to its request ID, including cancellation before dispatch and stale results already in transit. The canonical editor keeps microphone measurements bound to their speaker and invalidates predictions when the display clock changes. The SDK negotiates a compatible format for the selected channel instead of rejecting a usable alternative. Empty trailing visits do not replace the last nonempty source's tail gain/headroom. These corrections are shared in Aède and the canonical UI; no analysis or DSP calculation is copied here.

## Native speaker output through eight channels

The shared preview output now preserves conventional source speaker positions through 7.1 when the default device advertises a compatible source-width or eight-channel configuration. Otherwise it uses the existing peak-safe stereo/mono downmix; stereo sources never synthesize surround content. The SDK owns speaker-role mapping, rate conversion, per-source-channel EQ/IR/delay/routing, tail attribution and one limiter envelope shared across all admitted outputs. No playback math is copied into FlacCompagnon. Front-pair diagnostics remain distinct from the whole-bus true-peak evidence.

Wide output admits linked output EQ/compensation and mono output IR. Headphone crossfeed, active independent L/R output EQ and stereo output IR are explicitly refused on a wide speaker route; individual speakers use source-channel controls. Source analyses, loudness channel admission and original integer/DoP profiles retain their separate existing limits. The CLI/profile renderer and Phémios consume the same source primitives. Driver channel order, actual speaker connections and acoustic results still require physical qualification. This delivery checks sources/native metadata without rebuilding an App.

Malformed capture settings/calibration are refused before music stops, and a correction interval below the design grid resolution cannot publish an empty preview. Shared release preparation advances audio and AutoEq together; normal FlacCompagnon development retains its reviewed immutable revision and does not require a sibling Aède checkout.

The first generated wide-preview frame now uses the requested volume, including silence, rather than starting a ramp from unity. Retained independent EQ controls do not block native speaker output while bypassed; active incompatible settings still require the stereo route or per-source-channel controls. These rules live in the shared SDK, with no preview-specific DSP implementation.

Stereo programmes retain a stereo DSP bus on eight-channel-only interfaces, so crossfeed, independent L/R EQ and stereo IR remain usable. The SDK pads unused physical outputs with silence after final protection. Invalid active-channel PCM is refused before any channel pair advances volume or filter state; both rules are inherited from Aède without preview-specific processing.

## Shared final device quantization

Native PCM preview now inherits the same final converter as the CLI and Phémios: `aede-dsp::OutputQuantizer` selects exact-preserving plain PCM or processed TPDF, while `aede-audio::device_samples` owns device-word packing. There is no preview-side rounding, format-specific endpoint fix or second dither generator. The device adapter retains exact digital zero for mute, unused outputs and completed transport tails; finite float sinks and original integer/DoP paths remain separate. A continuous callback-owned sequence survives ordinary block boundaries. This silence-gated policy does not claim an unconditional noise floor or physical DAC qualification.

Device-free conformance tests cover sub-LSB conversion, float identity and integer endpoint saturation through the same SDK API. Analyses, their source measurements and the separate explicit file-conversion/export policy do not acquire device dither. Source-only verification leaves Apps and embedded engines unbuilt.

The shared SDK now waits for the final predicted host-playback deadline after PCM queue exhaustion before announcing preview completion. Later silent callbacks do not erase or extend that deadline. Unavailable driver timing uses a 100 ms scheduling allowance plus the final block duration; actual DAC completion remains unmeasured. Wide integer dither also survives large-magnitude conversion through the SDK’s corrected integer arithmetic. No local preview algorithm is added.
