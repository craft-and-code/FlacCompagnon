# Phémios shared UI

Canonical sources live in Phémios at `packages/ui/`. Phémios and its Storybook import these SolidJS presentation components directly. FlacCompagnon consumes a checked, versioned source snapshot through `@phemios/ui`, with matching Solid and Lucide peer dependencies. Neither consumer needs the other checkout to build.

Import `tokens.css` once before application styles. Components own their CSS and accept explicit presentation props, native button attributes and callbacks. They never import accounts, audio engines, Tauri or application state. The single anthracite/lime palette follows Phémios, independently of OS appearance.

`Button`, `IconButton` and `PlayButton` retain native keyboard/disabled semantics. `IconButton` receives its glyph through `icon`; neutral actions share accent glyph/border feedback without changing their resting background. Cover/row Play, queue append, Favourite, Listen later and missing-album dismissal reuse it across views. Primary playback retains its filled contrast. An explicit tooltip can differ from the accessible action name; forwarded class-list feedback is retained. Pending playback cancellation is an explicit `stop` state; busy form submission disables its button. `StatusBadge` keeps evidence colours separate from the brand accent. `DropHint` only presents a native drop invitation; the host owns routing and hit testing.

The Phémios explorer's `Shared UI/Companions` scenarios document the same implementations used by the applications, including FlacCompagnon's detection badges and native-drop invitation.

## Presentation parameters

`Button` accepts `tone` (`primary`, `secondary`, `ghost`, `danger`), `icon`, `busy`, native attributes, `class` and `style`. `PlayButton` accepts `state`, `label`, native attributes, `class` and `style`. Both inherit the host palette (`--accent`, `--accent-text`, `--surface-raised`) and size/radius tokens.

Override `--button-background`, `--button-color`, `--button-border`, `--button-hover-background`, `--button-hover-color` and `--button-hover-border` on an instance or a containing region to customize its states. Primary buttons invert their fill/foreground on hover; disabled buttons retain their disabled appearance. Storybook exposes host accent and hover colors as controls.

`PresetLibrary` and its `createPresetLibrary` controller present the shared Aède local-user library through one opaque operation. The backend owns every mutation, portable format and DSP field. Hosts supply the current profile identity, acknowledged-profile reader and explicit apply callback. The controller retires stale replies on profile/output changes and never applies a profile while merely saving, browsing or exporting. Full profile resources remain opaque.

The profile inspector also carries optional versioned advanced-effects metadata. `EffectsEditor` submits partial pure operations through the existing controller, `ImpulseView` plots SDK-prepared coefficients/response, and `DspFeedback` displays the SDK's generated-PCM observer. `parseDspFeedback` is the sole client protocol parser; `createDspFeedback` retires asynchronous subscriptions by native owner and availability. Hosts forward their existing state/level events and never calculate filter bounds, response curves or gain reduction.

The advanced effects view optionally carries core-prepared fractional opposite-ear delay, supported head-shadow slopes and fixed pink-response EQ level compensation. The editor forwards these through `effects_patch`; it does not design filters, estimate programme loudness or calculate gain. Legacy inspection replies retain their existing controls. Headroom/limiting may prevent the estimated level match. This is unrelated to original-bit playback, where modifying effects remain unavailable.

`RoomCorrection` presents the SDK's magnitude-fit preview, with an explicit draft/apply boundary. `RoomMicrophone` and `RoomCaptureController` select native devices, submit acquisition and retire/cancel stale jobs; they never record through the WebView or design coefficients. `RoomPreview` plots only the core-supplied measured interval. `SourceChannels` exposes the core's supported masks, matrix and per-channel controls; `SourceChannelFilters` edits existing EQ/mono-IR documents. All math, validation, device ownership and tails remain in Aède. Hosts use the same optional capture service and declare microphone usage on macOS; no sound begins on mount or enumeration.
