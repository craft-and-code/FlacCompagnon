import { createSignal } from "solid-js";

/** Normal keeps the precise overlapping transform; Fast draws the whole track
 * during the opening decode, one non-overlapping 2048-point FFT per step. */
export type SpectrogramSpeed = "normal" | "fast";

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

// One app-wide value, shared by the preview and the inspector.
export const [spectrogramSpeed, setSpectrogramSpeed] = remembered<SpectrogramSpeed>(
  "spectrogramSpeed",
  ["normal", "fast"],
  "normal",
);

/** Transform length of the Fast preview, matching the Rust side. */
export const FAST_FFT = 2048 as const;
