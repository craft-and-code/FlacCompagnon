import { createMemo, createSignal, onCleanup } from "solid-js";
import type { createAppState } from "./createAppState";
import { useInspection } from "../inspection/useInspection";
import type { Snapshot } from "../inspection/model";
import { SpectrumCache } from "../inspection/spectrumCache";

export const RENAME_CLICK_GAP_MS = 500;

/** The first selection normally inserts the tag sidebar to the left of the
 * table. Delay that layout shift until a second pointer click can land on
 * the same cell. Selection itself and keyboard navigation stay immediate. */
export function useTrackInspection(app: ReturnType<typeof createAppState>) {
  const [path, choose] = createSignal<string>();
  const [hold, delay] = createSignal(false);
  const drafts = new Map<string, Snapshot>();
  const spectra = new SpectrumCache();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  function select(path: string, event: MouseEvent) {
    if (
      !app.selection.selectedPaths.length &&
      event.detail === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      delay(true);
      clearTimeout(timer);
      timer = setTimeout(() => delay(false), RENAME_CLICK_GAP_MS);
    }
    app.guardedSelectRow(path, event);
  }
  const disabled = () => app.appBusy() || !!app.pendingAction() || !!app.editingPath();
  function open(target: string) {
    if (!disabled()) choose(target);
  }
  const preview = createMemo(() => {
    const files = app.displayedFiles();
    const selected = app.visibleSelectedPaths();
    if (selected.length) {
      const cursor = app.selection.cursor;
      const focus = cursor && selected.includes(cursor) ? cursor : selected[0];
      return files.find((file) => file.path === focus);
    }
    return (
      files.find(
        (file) =>
          !file.error &&
          !app.presence.missing.has(file.path) &&
          !app.analysis.isImported(file.path),
      ) ?? files[0]
    );
  });

  // A report may refer to a file chosen by its author. Wait for explicit inspection
  // before decoding it. Local album drops already identify the user's audio.
  const source = createMemo(() => {
    const current = path();
    if (app.appBusy()) return;
    const file = current ? app.displayedFiles().find((f) => f.path === current) : preview();
    if (!file || file.error || app.presence.missing.has(file.path)) return;
    if (current || !app.analysis.isImported(file.path)) return file;
  });
  // Keep the decode alive while expanding the preview into the full inspector.
  const audio = createMemo(() => {
    const file = source();
    if (file) return useInspection(file, app.playback, drafts, spectra, () => !!path());
  });
  return {
    preview,
    audio,
    disabled,
    missing: (path: string) => app.presence.missing.has(path),
    path,
    choose,
    select,
    open,
    showTags: () => !hold() && app.selection.selectedPaths.length > 0,
  };
}
