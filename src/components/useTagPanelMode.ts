import { createSignal } from "solid-js";

export type TagPanelMode = "view" | "edit";

/** Editing tags is an explicit choice for the current session. */
export function useTagPanelMode() {
  const [mode, choose] = createSignal<TagPanelMode>("view");
  return { mode, choose };
}
