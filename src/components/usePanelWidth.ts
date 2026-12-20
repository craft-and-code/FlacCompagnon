import { createSignal } from "solid-js";

/** Narrow enough to leave the table its room, wide enough for the cover and the field labels. */
export const PANEL_MIN_WIDTH = 240;
/** Past this the results table would lose more than it gains. */
export const PANEL_MAX_WIDTH = 640;

export const clampPanelWidth = (width: number) =>
  Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width)));

// Same wrapped-localStorage pattern as useColumnPrefs.ts: a webview with
// storage disabled would otherwise throw on startup.
function stored(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isFinite(value) && value > 0 ? clampPanelWidth(value) : null;
  } catch {
    return null;
  }
}

/** A side panel's width chosen by dragging its handle, remembered across
 * launches. `null` keeps the stylesheet's default width. */
export function usePanelWidth(key: string) {
  const [width, setWidth] = createSignal<number | null>(stored(key));
  const choose = (next: number | null) => {
    const value = next === null ? null : clampPanelWidth(next);
    setWidth(value);
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch {
      /* ignore */
    }
  };
  return { width, choose };
}
