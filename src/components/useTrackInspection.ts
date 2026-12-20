import { batch, createMemo, createSignal, onCleanup } from "solid-js";
import type { createAppState } from "./createAppState";
import { useInspection } from "../inspection/useInspection";
import type { Finding } from "../inspection/evidence";
import type { Snapshot } from "../inspection/model";
import { SpectrumCache } from "../inspection/spectrumCache";

export const RENAME_CLICK_GAP_MS = 500;

/** The first selection normally inserts the tag sidebar to the left of the
 * table. Delay that layout shift until a second pointer click can land on
 * the same cell. Selection itself and keyboard navigation stay immediate. */
export function useTrackInspection(app: ReturnType<typeof createAppState>) {
  const [path, setPath] = createSignal<string>();
  const [initialFinding, setInitialFinding] = createSignal<Finding>();
  function choose(target: string | undefined, finding?: Finding) {
    batch(() => {
      setInitialFinding(finding);
      setPath(target);
    });
  }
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
  function open(target: string, finding?: Finding) {
    if (!disabled()) choose(target, finding);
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
      files.find((file) => !file.error && !app.presence.missing.has(file.path)) ?? files[0]
    );
  });

  const source = createMemo(() => {
    const current = path();
    if (app.appBusy()) return;
    const file = current ? app.displayedFiles().find((f) => f.path === current) : preview();
    if (!file || file.error || app.presence.missing.has(file.path)) return;
    return file;
  });
  // Keep the decode alive while expanding the preview into the full inspector.
  const audio = createMemo(() => {
    const file = source();
    if (!file) return;
    return useInspection(file, app.playback, drafts, spectra, {
      expanded: () => !!path(),
      // On report import, let the presence check identify a playable row
      // before starting a decode for the first listed path.
      readyToPreview: () => !app.presence.checking,
    });
  });
  return {
    preview,
    audio,
    disabled,
    missing: (path: string) => app.presence.missing.has(path),
    path,
    initialFinding,
    choose,
    select,
    open,
    showTags: () => !hold() && app.selection.selectedPaths.length > 0,
  };
}
