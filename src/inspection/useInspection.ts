import { createEffect, createSignal, onCleanup } from "solid-js";
import * as api from "../api";
import type { FileAnalysis } from "../types";
import type { Session } from "./AudioPanel";
import type { AudioSource, Snapshot } from "./model";
import { nativeSignalSource } from "./useNativeSignal";
import { previewStream } from "./previewStream";
import { FAST_FFT, spectrogramLoad, spectrogramSpeed } from "./spectrogramPrefs";
import { useNativeListen, type Playback } from "./useNativeListen";
import { prefix, readVersion, type Version } from "./versions";

/** The report remains available even if a moved track can no longer be decoded. */
export function useInspection(
  track: FileAnalysis,
  playback: Playback,
  drafts: Map<string, Snapshot>,
  expanded: () => boolean,
) {
  const [session, setSession] = createSignal<Session>();
  const [error, setError] = createSignal("");
  const id = crypto.getRandomValues(new Uint32Array(1))[0];
  const fast = spectrogramSpeed() === "fast";
  const stream = previewStream();
  let closed = false;
  async function load() {
    const info = await api.openInspection(id, track.path, fast, stream.channel);
    stream.opened();
    if (closed) return;
    if (track.file_crc32 && info.crc !== track.file_crc32.toLowerCase()) {
      setError(
        "The file has changed since analysis. Analyze it again to align the signal with this report.",
      );
      return;
    }
    const audio: AudioSource = {
      name: track.file_name,
      buffer: info,
      digest: info.digest,
      crc: info.crc,
      bits: track.declared_bits,
    };
    const stem = prefix(audio.name);
    const versions: Version[] = [];
    try {
      const names = await api.inspectionVersions(id, stem);
      for (const name of names) {
        if (closed) return;
        try {
          const bytes = await api.inspectionImage(id, stem, name);
          const version = await readVersion(new File([bytes], name, { type: "image/png" }), audio);
          if (version) versions.push(version);
        } catch {
          if (!closed) setError("A saved image could not be opened.");
        }
      }
    } catch {
      setError("Saved views are unavailable. Check access to spectrograms/.");
    }
    if (closed) return;
    // The Fast preview already holds the whole-track view the first plot asks for.
    const seed: Parameters<typeof nativeSignalSource>[2] = fast
      ? {
          request: { start: 0, end: info.duration, fft: FAST_FFT, window: "Hann", channel: "mix" },
          result: stream.complete,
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
        return { image, view, name };
      },
      driver: {
        loudness: () => api.inspectionLoudness(id),
        signal: nativeSignalSource(id, info, seed),
        listen: (_channel, _error, initial) => useNativeListen(playback, track.path, initial),
      },
    });
  }
  const [started, setStarted] = createSignal(false);
  function start() {
    if (started() || closed) return;
    setStarted(true);
    void load().catch((e) => {
      if (!closed) setError(String(e));
    });
  }
  createEffect(() => {
    // Skip transient selections while moving through a long list.
    if (expanded()) return start();
    if (started() || spectrogramLoad() === "click") return;
    const timer = setTimeout(start, 160);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    closed = true;
    if (started()) void api.closeInspection(id).catch(() => {});
  });
  return { session, error, start, started, growing: stream.growing };
}
