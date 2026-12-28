import { createSignal } from "solid-js";
import { defaults, type AnalysisRequest } from "./model";

/** Normal keeps the precise overlapping transform; Fast draws the whole track
 * during the opening decode, one non-overlapping 2048-point FFT per step. */
export type SpectrogramSpeed = "normal" | "fast";
/** Whether selecting a row decodes its spectrogram by itself or waits for a click. */
export type SpectrogramLoad = "auto" | "click";

// Same wrapped-localStorage pattern as useColumnPrefs.ts: a webview with
// storage disabled would otherwise throw on startup.
function read<T extends string>(key: string, values: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return values.find((v) => v === value) ?? fallback;
  } catch {
    return fallback;
  }
}
function remembered<T extends string>(key: string, values: readonly T[], fallback: T) {
  const [value, set] = createSignal<T>(read(key, values, fallback));
  const choose = (next: T) => {
    set(() => next);
    try {
      localStorage.setItem(key, next);
    } catch {
      /* ignore */
    }
  };
  return [value, choose] as const;
}

// Preferences shared by the native menu, the preview and the inspector.
export const [spectrogramSpeed, setSpectrogramSpeed] = remembered<SpectrogramSpeed>(
  "spectrogramSpeed",
  ["normal", "fast"],
  "normal",
);
export const [spectrogramLoad, setSpectrogramLoad] = remembered<SpectrogramLoad>(
  "spectrogramLoad",
  ["auto", "click"],
  "auto",
);

export function useSpectrogramGuides(view: "inspector" | "oneFile") {
  const quick = view === "oneFile";
  const off = quick ? "0" : "off";
  const on = quick ? "1" : "on";
  const [choice, choose] = remembered(
    quick ? "oneFileGuides" : "inspectorFrequencyGuides",
    [off, on],
    quick ? on : off,
  );
  const visible = () => choice() === on;
  return [visible, () => choose(visible() ? off : on)] as const;
}

/** Transform length of the Fast preview, matching the Rust side. */
export const FAST_FFT = 2048 as const;

/** Match the whole-track transform streamed by the native opener. */
export function openingSpectrumRequest(duration: number, fast: boolean): AnalysisRequest {
  return {
    start: 0,
    end: duration,
    fft: fast ? FAST_FFT : defaults.fft,
    window: defaults.window,
    channel: defaults.channel,
  };
}
