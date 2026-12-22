import { createEffect, createSignal, onCleanup, untrack } from "solid-js";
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
  const [error, setError] = createSignal("");
  const id = crypto.getRandomValues(new Uint32Array(1))[0];
  const [fast, setFast] = createSignal(false);
  const stream = previewStream();
  let closed = false;
  // Rust reports its own stages through the preview stream; reading the
  // saved views back afterwards is the webview's own last step.
  const [views, setViews] = createSignal<OpenStep>();
  const [since, setSince] = createSignal(performance.now());
  const step = (): OpenStep => views() ?? stream.stage() ?? { stage: "waiting" };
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
  async function load(fast: boolean, startLive: boolean) {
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
    if (info.savedViews === null) {
      setError("Saved views are unavailable. Check access to spectrograms/.");
    }
    const names = info.savedViews ?? [];
    for (const [index, name] of names.entries()) {
      if (closed) return;
      setViews({ stage: "views", done: index, total: names.length });
      try {
        const bytes = await api.inspectionImage(id, stem, name);
        const version = await readVersion(new File([bytes], name, { type: "image/png" }), audio);
        if (version) versions.push(version);
      } catch {
        if (!closed) setError("A saved image could not be opened.");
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
      startLive,
      get current() {
        return drafts.get(audio.digest);
      },
      set current(view) {
        if (view) drafts.set(audio.digest, view);
      },
      store: async (_, stem, image, view) => {
        const name = await api.saveInspection(id, stem, await image.arrayBuffer());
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
  function openSignal(startLive: boolean) {
    if (decoding || closed) return;
    decoding = true;
    setSavedPreview(undefined);
    // A selected preview may have been waiting for a click while the menu changed.
    const useFast = untrack(spectrogramSpeed) === "fast";
    setFast(useFast);
    setSince(performance.now());
    setStarted(true);
    void load(useFast, startLive).catch((e) => {
      if (!closed) setError(String(e));
    });
  }
  const inspectSignal = () => openSignal(true);

  function start() {
    if (started() || closed) return;
    setStarted(true);
    // Batch PNGs have no editable state. They can be displayed by filename
    // without hashing or decoding the audio behind the report.
    void api.inspectionThumbnail(track.path).catch(() => undefined).then((bytes) => {
      if (closed || decoding) return;
      if (!bytes?.byteLength) return openSignal(false);
      setSavedPreview({
        name: base(track.file_name) + ".png",
        image: new Blob([bytes], { type: "image/png" }),
      });
    });
  }
  createEffect(() => {
    // Skip transient selections while moving through a long list.
    if (opening.expanded()) return start();
    if (started() || spectrogramLoad() === "click" || !opening.readyToPreview()) return;
    const timer = setTimeout(start, 160);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    closed = true;
    if (decoding) void api.closeInspection(id).catch(() => {});
  });
  return { session, error, start, started, savedPreview, inspectSignal, growing: stream.growing, step, since, fast };
}
