import { batch, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { FileAnalysis } from "../types";
import type { createAppState } from "./createAppState";
import { useInspection } from "../inspection/useInspection";
import type { Finding } from "../inspection/evidence";
import type { ViewDraft } from "../inspection/model";
import { SpectrumCache } from "../inspection/spectrumCache";

export const RENAME_CLICK_GAP_MS = 500;
const TAGS_HIDDEN_KEY = "tagPanelHidden";

// Album loudness updates replace a report row without changing the opened audio.
function sameInspectionSource(previous: FileAnalysis | undefined, next: FileAnalysis | undefined) {
  return previous === next || (
    !!previous && !!next &&
    previous.path === next.path &&
    previous.file_name === next.file_name &&
    previous.declared_bits === next.declared_bits &&
    previous.size_bytes === next.size_bytes &&
    previous.modified_unix === next.modified_unix &&
    previous.modified_subsec_nanos === next.modified_subsec_nanos &&
    previous.file_crc32 === next.file_crc32 &&
    previous.file_md5 === next.file_md5
  );
}

// Same wrapped-localStorage pattern as useColumnPrefs.ts.
function readHidden(): boolean {
  try {
    return localStorage.getItem(TAGS_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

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
  // Closing the tag panel only hides it; the selection stays, and the
  // summary strip offers a Tags button to bring it back. Remembered.
  const [analysisTagsHidden, setAnalysisTagsHidden] = createSignal(readHidden());
  const [batchTagsHidden, setBatchTagsHidden] = createSignal(false);
  const hasSelection = () => app.selection.selectedPaths.length > 0;
  const tagsHidden = () => app.analysis.tagsOnly() ? batchTagsHidden() : analysisTagsHidden();
  const hideTags = (hidden: boolean) => {
    if (app.analysis.tagsOnly()) {
      setBatchTagsHidden(hidden);
      return;
    }
    setAnalysisTagsHidden(hidden);
    try {
      localStorage.setItem(TAGS_HIDDEN_KEY, hidden ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  createEffect(() => {
    if (!app.analysis.tagsOnly() || !hasSelection()) setBatchTagsHidden(false);
  });
  const drafts = new Map<string, ViewDraft>();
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
    if (!disabled() && !app.analysis.tagsOnly()) choose(target, finding);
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

  const source = createMemo<FileAnalysis | undefined>((previous) => {
    const current = path();
    const measuringAlbum = app.analysis.measuringAlbum;
    // Rust keeps one active inspection session. Reopen this track after the
    // one-file viewer closes so neither view uses a retired session.
    if (app.analysis.tagsOnly() || app.oneFile.view()) return;
    if (app.appBusy() && !measuringAlbum) return;
    const file = current ? app.displayedFiles().find((f) => f.path === current) : preview();
    if (!file || file.error || app.presence.missing.has(file.path)) return;
    // Keep the existing table preview during measurement. A different selection can open afterward.
    if (measuringAlbum && !current && !sameInspectionSource(previous, file)) return;
    return file;
  }, undefined, { equals: sameInspectionSource });
  // Keep the decode alive while expanding the preview into the full inspector.
  const audio = createMemo(() => {
    const file = source();
    if (!file) return;
    return useInspection(file, app.playback, drafts, spectra, {
      expanded: () => !!path(),
      // On report import, let the presence check identify a playable row
      // before starting a decode for the first listed path.
      readyToPreview: () => !app.presence.checking && !app.analysis.measuringAlbum,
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
    showTags: () => !hold() && !tagsHidden() && hasSelection(),
    canReopenTags: () => tagsHidden() && (!app.analysis.tagsOnly() || hasSelection()),
    // Unapplied panel edits belong to the selection. Changes already applied
    // to the table stay available when this panel closes.
    closeTags: () => app.guardTagDraft(() => hideTags(true)),
    openTags: () => hideTags(false),
  };
}
