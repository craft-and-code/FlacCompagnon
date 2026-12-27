# SolidJS interface and Phémios components

FlacCompagnon uses SolidJS, TypeScript and Vite. The Rust workspace, typed IPC wrappers and payloads retain their existing contracts. Application ownership lives in `createAppState`; list/cache projections, selection confirmations, table shortcuts, report actions and conversion playback coordination each have a separate controller. `AppView` owns the desktop layout. Optional panels remain lazy-loaded.

Controllers expose live getters or Solid accessors. Keep props reactive rather than destructuring their current values; use memos for derived values, and cleanup for native listeners, observers and timers. Lifecycle code uses Solid owners directly; there is no React compatibility layer. Atomic path/report changes use `batch` so selection pruning cannot run halfway through a rename. The virtual table keys rows by file path, keeps the edited path mounted outside the visible range, and gives the filename editor its own lifetime.

## Shared source

Phémios owns `packages/ui/`. Its application imports the canonical Button and PlayButton, and its Storybook documents the same package at **Shared UI → Companions**. The package also includes compact icon actions, detection/quality badges and native-drop invitations. All controls are presentation-only: the host owns accounts, native events, writes and playback.

FlacCompagnon consumes `@phemios/ui` from the tracked `vendor/phemios-ui/` source snapshot. This allows a fresh checkout or CI build without a sibling repository, network import or running Storybook. `vendor/phemios-ui.provenance.json` records every source hash and the Phémios base revision. The package sources now come from the committed canonical Phémios revision recorded in that manifest; this is a source snapshot, not a published npm release.

After reviewing a canonical change, explicitly synchronize it:

```bash
node scripts/sync-phemios-ui.mjs /path/to/phemios
node scripts/sync-phemios-ui.mjs --check
npm ci
npm test
npm run build
```

Both repositories must retain the shared source changes when committing this migration. Further UI changes belong in the canonical Phémios package, followed by snapshot synchronization; do not edit the vendor copy independently. Local application styles only add placement and semantic aliases. Button colors expose per-instance or scoped CSS parameters for background, text, border and each hover counterpart; the Storybook color controls demonstrate both the canonical and blue host palettes.

### Shared analysis results

FlacCompagnon maintains the report summary, measured values and check descriptions in `src/inspection/AnalysisResults.tsx` and its dependencies. Phémios consumes a reviewed source snapshot of that component for both saved catalogue entries and offline reports. Refresh it from Phémios with `node scripts/sync-analysis-results.mjs --sync` and verify it with `npm run check:vendor`. Only the refresh needs both checkouts. Phémios owns the catalogue, freshness, section preferences and event timeline.

## Appearance

Shared Phémios controls retain their structure and states. `src/theme.css` applies FlacCompagnon's website identity: the same `#0d0e13` background, blue `#4b82f0` accent and matching surfaces/text. Detection colours remain independent of the brand accent. OS colour preferences and the retired local `theme` value do not select another palette. The theme button and its controller have been removed.

## Verification and boundaries

`npm test` covers existing analysis, state, native routing and playback regressions plus actual Solid DOM tests for native import/report routing, separate conversion/cover targets, tag saves and discard confirmation, subscription cleanup and a persistent rename draft among 10,000 files. Additional DOM cases preserve column-menu keyboard focus, saved DAC selection during refresh, and bitrate selection across lossy formats. Playback tests now use real Solid owners/signals with controlled native events and IPC. The browser table fixture remains available through `node tests/build-table-performance.mjs`.

Source/build and controlled browser checks do not prove real OS drop delivery, installed-App menus, hardware audio output or acceptance on other operating systems. Those remain native acceptance checks. No Rust audio/analysis algorithm changes are part of this migration.

Embedded artwork that exceeds the bounded preview budget no longer makes a file's text tags unavailable. The tag panel reports omitted previews, and sparse text edits retain the original picture data. Tag copying still refuses an incomplete picture set rather than silently dropping artwork.

The Aède dependency includes the shared minimal player's recoverable CPAL `Xrun` correction, with regressions for continued queue consumption and fatal-device retirement. Standard native builds use the committed shared source directly; see [shared audio](shared-audio.md#recoverable-output-notifications). Native acceptance on macOS confirms advancing playback on two original Laibach FLACs and a 16-bit export, plus pause/resume and next-track handling. These checks run muted and do not constitute a listening assessment. The footer row has equal clearance above and below; its controls remain centered with the output options expanded and at the minimum content width.

Missing-file relocation captures its current report before opening a folder dialog. Replacement, reset, disposal or a newer relocation retires pending results and errors before they can change paths, selection or tag caches. The native lookup remains read-only.

### Shared album evidence

The desktop **Analysis → Measure Album Loudness** command records an optional `album_loudness` value for each measured album. Ordinary imports measure individual tracks. Numbered disc folders group under the parent. The Aède `loudness-json` codec records ordered canonical source identities, decoder and method provenance, and whole-album measurement. Saved JSON reports preserve this evidence for reuse, including for normalized playback in Phémios when Aède validates a current match. CSV uses the fixed `album_integrated_lufs` column and leaves the cell empty when no measurement is available. Incomplete groups remain unavailable, and older reports without this measurement remain readable. The current FlacCompagnon preview sends audio output settings only.

### Equalization editor

`EqualizerEditor` is maintained only in the canonical Phémios UI package and snapshotted here with provenance. It edits the complete Aède profile through `playback_profile`; optional `response_rate` returns shared defaults, bounds, modes, selected bands and coefficient responses. Parametric 1–32 and graphic 10/15/31 controls, linked/independent L/R and inactive settings are owned by the SDK. The display clock is explicitly theoretical and checked again against the real playback clock. Drafts require Apply; queued edits and owner retirement prevent stale operations from overwriting newer intent. No filtering, coefficient or freshness mathematics lives in the renderer.

### Local AutoEq and parameter points

The canonical editor sends pure `operation` requests through the existing profile bridge. Aède alone imports PK/LSC/HSC parametric text, applies the selected-channel/global-preamp rules, retains attribution/original controls and validates the preview. Explicit Apply stays separate from preview; combining a loaded IR requires explicit consent. The pointer widget supplies only normalized plot geometry. Frequency/gain/Q mapping, allowed graphic axes and actual coefficients stay in Rust. Native responses are owner-qualified by the shared controller; pending pointer moves coalesce, cancellation restores the exact prior draft and late replies cannot overwrite another owner. Both client interfaces use this same recorded source, not separate implementations.

File read/UTF-8/budget errors prevent previewing earlier input until the user explicitly edits the text or selects a readable file. Automatic file names track the selection while personal correction names remain. Drags send only touched axes, including their return to the starting coordinate; vertical motion preserves off-display centres. Cancellation and capture-loss events only end the gesture belonging to that pointer.

### Shared AutoEq discovery

The canonical catalogue component adds explicit search, measurement-variant selection, pagination, refresh and download/preview. Search terms are matched locally against a pinned index; selected public files are resolved by Aède. Source URLs, immutable revision and copyright/licence notices survive profile export. Search errors and retired replies cannot replace a valid DSP draft. Viewing an album or starting playback never fetches this catalogue. The complete interface is the same recorded source as Phémios.

The canonical advanced-effects controls, IR plots and produced-PCM observer are synchronized with the equalizer. The snapshot includes the shared rotary controls and the icon button's custom tooltip support. Native adapters forward only the generic profile operation and existing level payload; DSP validation and response/meter calculations stay in Aède.

The renderer controls and integrity panel are canonical Phémios components too. Target LUFS, clock, resampling quality and queue admission remain Aède operations; preview forwards the opaque profile. Local source decoder evidence and queue counters share the same evidence JSON and owner-retirement hook. Local preview does not claim a network transport comparison. New controls take effect when playback reopens; no App bundle is rebuilt by source verification.

The shared observer contains and reports a failed native unlisten during owner retirement; it does not overwrite the next owner or leak an unhandled promise rejection. The SDK also preserves legacy gain ownership across scheduling-only changes and rejects an impossible queue reserve. Album measurement reuse remains delegated to the shared evidence/cache policy, not reimplemented in the preview adapter.

Q width handles, filter transition diagnostics and driver-delay evidence come from the same canonical snapshot. The existing generic profile bridge accepts an optional current preview owner for compatible live filter updates; source/clock/protection changes explicitly remain for the next open. The native serial owner guard and Aède’s single admission/transition implementation are reused. The shared original-integer source reader now admits FLAC/RIFF PCM WAV32; ordinary preview remains a DSP/f32 output, not a physical bit-perfect qualification.

## Integer transport and preview scope

The pinned Aède SDK now owns the optional original-integer server transport codec and its typed, bounded, stream/epoch/range-bound integrity checks. Preview remains a local DSP/f32 player; it does not need a network codec, and enables no duplicate wire implementation. The shared player now closes live-filter admission atomically at decoded EOF and drains the last accepted filter’s causal tail without extending programme-time accounting. Exact native integer output remains a subsequent shared-player/backend qualification step. Source-only verification and native metadata checks do not rebuild Apps or embedded engines.

The SDK's exact output/session contracts now live alongside its integer reader, independently of catalogue and Tauri. The local preview host's device-free conformance test verifies the public 32-bit API and float-precision refusal. This does not switch the current preview's native output mode. Aède documents the dependency DAG and registry-delivery prerequisites; publishing analysis alone cannot remove its shared-audio/spectrogram prerequisites. Each product retains its own lockfile and optional feature selection.

The canonical equalizer also includes room measurement/preview and source-channel forms. Microphone acquisition uses the optional Aède native service, never WebView recording. Its shared controller tests cancellation, stale ownership and malformed replies. Per-channel filters use Aède's existing EQ and inline mono-IR schema; the matrix is presentation only. These controls remain drafts until explicitly applied and do not add DSP calculations to this App.
