import { batch, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import * as api from "../api";
import type { FileAnalysis } from "../types";
import type { Session } from "./AudioPanel";
import type { AudioSource, ViewDraft } from "./model";
import { nativeSignalSource } from "./useNativeSignal";
import { spectrumKey, type SpectrumCache } from "./spectrumCache";
import type { OpenStep } from "./openingSteps";
import { previewStream } from "./previewStream";
import { FAST_FFT, openingSpectrumRequest, spectrogramLoad, spectrogramSpeed } from "./spectrogramPrefs";
import { useNativeListen, type Playback } from "./useNativeListen";
import { base, prefix, readVersion, type Version } from "./versions";

/** The report remains available even if a moved track can no longer be decoded. */
export function useInspection(
  track: FileAnalysis,
  playback: Playback,
  drafts: Map<string, ViewDraft>,
  spectra: SpectrumCache,
  opening: { expanded: () => boolean; readyToPreview: () => boolean },
) {
  const [session, setSession] = createSignal<Session>();
  const [inspectorSession, setInspectorSession] = createSignal<Session>();
  const [savedPreview, setSavedPreview] = createSignal<Version>();
  const [savedRevision, setSavedRevision] = createSignal(0);
  const [error, setError] = createSignal("");
  const id = crypto.getRandomValues(new Uint32Array(1))[0];
  const [fast, setFast] = createSignal(false);
  const stream = previewStream();
  const batchName = base(track.file_name) + ".png";
  let closed = false;
  let invalidated = false;
  let sourceCheck: Promise<void> | undefined;
  // Rust reports its own stages through the preview stream; reading the
  // saved views back afterwards is the webview's own last step.
  const [views, setViews] = createSignal<OpenStep>();
  const [since, setSince] = createSignal(performance.now());
  const verifying = () => opening.expanded() && !!session() && !inspectorSession();
  const step = (): OpenStep => verifying()
    ? { stage: "verifying" }
    : views() ?? stream.stage() ?? { stage: "waiting" };
  // The compact preview may already be decoding when the inspector opens.
  const stage = createMemo(() => step().stage);
  const stageSince = createMemo(() => stage() === "waiting" ? since() : performance.now());
  async function load(fast: boolean, live: boolean) {
    const openedInInspector = untrack(opening.expanded);
    const cached = spectra.getOpening(track.path, fast);
    const stem = prefix(track.file_name);
    const policy = cached ? "cached" : live ? "live" : "auto";
    const info = await api.openInspection(
      id, track.path, stem, { fast, policy, expectedCrc32: track.file_crc32 }, stream.channel,
    );
    if (closed) return;
    const request = openingSpectrumRequest(info.duration, fast);
    // Validate the digest even for a path hit. A changed file already has a
    // fresh session, so the regular transform can use it without reopening.
    let image = cached?.digest === info.digest ? cached.spectrum : undefined;
    if (info.streamed) {
      stream.opened();
      image = await stream.complete.catch(() => undefined);
      if (closed) return;
      if (image) {
        const key = spectrumKey(info.digest, request, fast);
        spectra.set(key, { digest: info.digest, spectrum: image });
        spectra.rememberOpening(track.path, fast, key);
      }
    } else stream.discard();
    const audio: AudioSource = {
      name: track.file_name,
      buffer: info,
      digest: info.digest,
      crc: info.crc,
      bits: track.declared_bits,
    };
    const versions: Version[] = [];
    if (info.savedViews === null && !opening.expanded()) {
      setError("Saved views are unavailable. Check access to spectrograms/.");
    }
    // Only the compact preview reuses numbered PNGs. The inspector opens
    // the live signal and lets the gallery load those images on demand.
    const names = opening.expanded() ? [] : info.savedViews ?? [];
    for (const [index, name] of names.entries()) {
      if (closed) return;
      if (opening.expanded()) break;
      // The compact preview has already tried the matching batch PNG.
      if (name.toLowerCase() === batchName.toLowerCase()) continue;
      setViews({ stage: "views", done: index, total: names.length });
      try {
        const bytes = await api.inspectionImage(id, stem, name);
        const version = await readVersion(new File([bytes], name, { type: "image/png" }), audio);
        if (version) versions.push(version);
      } catch {
        if (!closed && !opening.expanded()) setError("A saved image could not be opened.");
      }
    }
    if (closed) return;
    const seed = image && { request, result: image };
    const opened: Session = {
      source: audio,
      fft: fast ? FAST_FFT : undefined,
      versions,
      persistent: true,
      native: true,
      get current() {
        return drafts.get(audio.digest);
      },
      set current(view) {
        if (view) drafts.set(audio.digest, view);
      },
      store: async (_, stem, image, view) => {
        const name = await api.saveInspection(id, stem, await image.arrayBuffer());
        setSavedRevision((revision) => revision + 1);
        return { image, view, name };
      },
      driver: {
        loudness: () => api.inspectionLoudness(id),
        signal: nativeSignalSource(id, track.path, info, spectra, fast, seed),
        listen: (_channel, _error, initial) => useNativeListen(playback, track.path, initial, id),
      },
    };
    batch(() => {
      if (openedInInspector && opening.expanded()) setInspectorSession(opened);
      setSession(opened);
    });
  }
  const [started, setStarted] = createSignal(false);
  let decoding = false;
  let previewStarted = false;
  let triedLegacy = false;
  function inspectSignal(live = true) {
    if (decoding || closed) return;
    decoding = true;
    // A selected preview may have been waiting for a click while the menu changed.
    const useFast = untrack(spectrogramSpeed) === "fast";
    setFast(useFast);
    setSince(performance.now());
    setStarted(true);
    void load(useFast, live).catch((e) => {
      if (!closed) setError(String(e));
      stream.discard();
    });
  }

  function start() {
    if (previewStarted || closed || invalidated) return;
    previewStarted = true;
    setStarted(true);
    // Batch PNGs have no editable state. They can be displayed by filename
    // without hashing or decoding the audio behind the report.
    void startPreview();
  }
  async function startPreview(legacy = false): Promise<void> {
    if (legacy) triedLegacy = true;
    const bytes = await api.inspectionThumbnail(track.path, legacy || undefined).catch(() => undefined);
    if (closed || invalidated) return;
    if (!bytes?.byteLength) {
      if (!legacy) return startPreview(true);
      return inspectSignal(opening.expanded());
    }
    setSavedPreview({
      name: batchName,
      image: new Blob([bytes], { type: "image/png" }),
    });
  }
  function rejectPreview(version: Version) {
    if (closed || savedPreview() !== version) return;
    setSavedPreview(undefined);
    if (triedLegacy) inspectSignal();
    else void startPreview(true);
  }

  function verifyForInspector(opened: Session) {
    let active = true;
    onCleanup(() => { active = false; });
    setSince(performance.now());
    sourceCheck ??= api.verifyInspectionSource(id).finally(() => { sourceCheck = undefined; });
    void sourceCheck.then(
      () => {
        if (active && !closed) setInspectorSession(opened);
      },
      () => {
        // Dismissing the inspector leaves the compact preview alive for the same source.
        if (closed || session() !== opened) return;
        invalidated = true;
        batch(() => {
          setSession(undefined);
          setInspectorSession(undefined);
          setSavedPreview(undefined);
          setError("The audio file has changed or is unavailable. Analyze the file again to inspect it.");
        });
        void api.closeInspection(id).catch(() => {});
      },
    );
  }

  createEffect(() => {
    // Skip transient selections while moving through a long list.
    if (opening.expanded()) {
      const opened = session();
      if (!opened) return inspectSignal();
      if (untrack(inspectorSession) !== opened) verifyForInspector(opened);
      return;
    }
    setInspectorSession(undefined);
    if (previewStarted || spectrogramLoad() === "click" || !opening.readyToPreview()) return;
    const timer = setTimeout(start, 160);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    closed = true;
    stream.discard();
    if (decoding && !invalidated) void api.closeInspection(id).catch(() => {});
  });
  const growing = () => (error() || verifying()) ? undefined : stream.growing();
  return {
    session, inspectorSession, error, start, started, inspectSignal, savedPreview, rejectPreview,
    savedRevision, growing, step, since, stageSince, fast,
  };
}
