import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";
import * as api from "../api";
import type { FileAnalysis, InspectionOverview } from "../types";
import type { Session } from "./AudioPanel";
import type { AudioSource } from "./model";
import type { ViewDraft } from "./viewPalette";
import { nativeSignalSource } from "./useNativeSignal";
import type { SpectrumCache } from "./spectrumCache";
import type { OpenStep } from "./openingSteps";
import { previewStream } from "./previewStream";
import { FAST_FFT, spectrogramLoad, spectrogramSpeed } from "./spectrogramPrefs";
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
  const [savedPreview, setSavedPreview] = createSignal<Version>();
  const [savedRevision, setSavedRevision] = createSignal(0);
  const [error, setError] = createSignal("");
  const id = crypto.getRandomValues(new Uint32Array(1))[0];
  const [fast, setFast] = createSignal(false);
  const stream = previewStream();
  const batchName = base(track.file_name) + ".png";
  let closed = false;
  // Rust reports its own stages through the preview stream; reading the
  // saved views back afterwards is the webview's own last step.
  const [views, setViews] = createSignal<OpenStep>();
  const [since, setSince] = createSignal(performance.now());
  const step = (): OpenStep => views() ?? stream.stage() ?? { stage: "waiting" };
  // The compact preview may already be decoding when the inspector opens.
  const stage = createMemo(() => step().stage);
  const stageSince = createMemo(() => stage() === "waiting" ? since() : performance.now());
  function accepted(info: InspectionOverview) {
    if (closed) return false;
    if (track.file_crc32 && info.crc !== track.file_crc32.toLowerCase()) {
      setError(
        "The file has changed since analysis. Analyze it again to align the signal with this report.",
      );
      return false;
    }
    return true;
  }
  async function load(fast: boolean) {
    const previewKey = `fast:${track.path}`;
    const cached = fast ? spectra.get(previewKey) : undefined;
    const stem = prefix(track.file_name);
    let info = await api.openInspection(id, track.path, stem, fast && !cached, stream.channel);
    if (!accepted(info)) return;
    // The path only suggests a cache hit. The newly verified bytes decide whether to reuse it.
    if (cached && info.digest !== cached.digest && !info.savedViews?.length) {
      info = await api.openInspection(id, track.path, stem, true, stream.channel);
      if (!accepted(info)) return;
    }
    const reused = cached?.digest === info.digest ? cached.spectrum : undefined;
    if (info.fastPreview) {
      stream.opened();
      const digest = info.digest;
      void stream.complete.then(
        (spectrum) => {
          if (!closed) spectra.set(previewKey, { digest, spectrum });
        },
        () => {},
      );
    }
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
    // The Fast preview already holds the whole-track view the first plot asks for.
    const seed: Parameters<typeof nativeSignalSource>[3] = reused || info.fastPreview
      ? {
          request: { start: 0, end: info.duration, fft: FAST_FFT, window: "Hann", channel: "mix" },
          result: reused ? Promise.resolve(reused) : stream.complete,
        }
      : undefined;
    setSession({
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
        signal: nativeSignalSource(id, info, spectra, seed),
        listen: (_channel, _error, initial) => useNativeListen(playback, track.path, initial),
      },
    });
  }
  const [started, setStarted] = createSignal(false);
  let decoding = false;
  let previewStarted = false;
  let triedLegacy = false;
  function inspectSignal() {
    if (decoding || closed) return;
    decoding = true;
    // A selected preview may have been waiting for a click while the menu changed.
    const useFast = untrack(spectrogramSpeed) === "fast";
    setFast(useFast);
    setSince(performance.now());
    setStarted(true);
    void load(useFast).catch((e) => {
      if (!closed) setError(String(e));
    });
  }

  function start() {
    if (previewStarted || closed) return;
    previewStarted = true;
    setStarted(true);
    // Batch PNGs have no editable state. They can be displayed by filename
    // without hashing or decoding the audio behind the report.
    void startPreview();
  }
  async function startPreview(legacy = false): Promise<void> {
    if (legacy) triedLegacy = true;
    const bytes = await api.inspectionThumbnail(track.path, legacy || undefined).catch(() => undefined);
    if (closed) return;
    if (!bytes?.byteLength) {
      if (!legacy) return startPreview(true);
      return inspectSignal();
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
  createEffect(() => {
    // Skip transient selections while moving through a long list.
    if (opening.expanded()) return inspectSignal();
    if (previewStarted || spectrogramLoad() === "click" || !opening.readyToPreview()) return;
    const timer = setTimeout(start, 160);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    closed = true;
    if (decoding) void api.closeInspection(id).catch(() => {});
  });
  return { session, error, start, started, inspectSignal, savedPreview, rejectPreview, savedRevision, growing: stream.growing, step, since, stageSince, fast };
}
