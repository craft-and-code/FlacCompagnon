import { createSignal } from "solid-js";

export type TagPanelMode = "view" | "edit";
const KEY = "tagPanelMode";

// Same wrapped-localStorage pattern as useColumnPrefs.ts: a webview with
// storage disabled would otherwise throw on startup. Edit stays the default,
// which is how the panel has always behaved.
function stored(): TagPanelMode {
  try {
    return localStorage.getItem(KEY) === "view" ? "view" : "edit";
  } catch {
    return "edit";
  }
}

// One app-wide value: the panel's own switch and Settings set the same one.
const [mode, setMode] = createSignal<TagPanelMode>(stored());
const choose = (next: TagPanelMode) => {
  setMode(next);
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* ignore */
  }
};

/** Whether the tag panel edits tags or only shows them, remembered across launches. */
export function useTagPanelMode() {
  return { mode, choose };
}
