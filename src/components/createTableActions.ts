import { batch, type Accessor } from "solid-js";
import type { MutableRef } from "../handles";
import type { GlobalShortcutOptions } from "./globalShortcut";
import type { useAnalysis } from "./useAnalysis";
import { useGlobalShortcut } from "./useGlobalShortcut";
import type { usePlayback } from "./usePlayback";
import type { SelectionModifiers, useSelection } from "./useSelection";
import type { TableScrollHandle } from "./useTableWindow";
interface ShortcutOptions {
  analysis: ReturnType<typeof useAnalysis>;
  playback: ReturnType<typeof usePlayback>;
  selection: ReturnType<typeof useSelection>;
  displayedPaths: Accessor<string[]>;
  shortcutOptions: Accessor<GlobalShortcutOptions>;
  resultsTableRef: MutableRef<TableScrollHandle | null>;
  guardedSelectRow: (path: string, event: SelectionModifiers) => void;
  guardedSelectAll: () => void;
  guardedDeselectAll: () => void;
  resetSearch: () => void;
}
/** TableActions retains the existing native interaction contract. */
export function createTableActions({
  analysis,
  playback,
  selection,
  displayedPaths,
  shortcutOptions,
  resultsTableRef,
  guardedSelectRow,
  guardedSelectAll,
  guardedDeselectAll,
  resetSearch,
}: ShortcutOptions) {
  const deleteSelected = () => {
    const paths = selection.selectedPaths;
    if (paths.length === 0) return;
    paths.forEach((path) => playback.stopIfPlaying(path));
    // One call for every path, not a loop of single removals: `removeFile`
    // in a loop would read the same stale report on each iteration and lose
    // all but the last removal (see `removeFiles`'s doc comment).
    batch(() => {
      analysis.removeFiles(paths);
      selection.clearSelection();
    });
  };
  const reset = () => {
    if (selection.selectedPaths.length > 0) {
      deleteSelected();
      return;
    }
    playback.stop();
    analysis.reset();
    resetSearch();
  };
  const deleteRow = (path: string, isSelected: boolean) => {
    // If the row is part of a multi-selection, delete all selected rows.
    // Otherwise, delete only this row.
    if (isSelected && selection.selectedPaths.length > 1) {
      deleteSelected();
    } else {
      playback.stopIfPlaying(path);
      analysis.removeFile(path);
    }
  };
  // DEL (or Backspace on Mac) removes all selected rows.
  useGlobalShortcut(
    () => (ev) => {
      if (ev.key !== "Delete" && ev.key !== "Backspace") return;
      if (selection.selectedPaths.length === 0) return;
      ev.preventDefault();
      deleteSelected();
    },
    () => shortcutOptions(),
  );
  // Up/Down move the selection one row through the *displayed* order, so the
  // keyboard follows the search filter and any manual drag-reorder rather
  // than some underlying list the user cannot see. Shift extends instead of
  // replacing, matching what Shift+click already does.
  //
  // With nothing selected yet, Down starts at the top and Up at the bottom —
  // the same convention as a native list, and more useful than doing nothing.
  useGlobalShortcut(
    () => (ev) => {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      const paths = displayedPaths();
      if (paths.length === 0) return;
      ev.preventDefault();
      const down = ev.key === "ArrowDown";
      // Step from the selection's moving end, not from its last stored entry:
      // the selection is kept in display order, so its last entry is its bottom
      // row and never moves while extending upwards. See `useSelection`'s
      // `cursor`.
      const from = selection.cursor == null ? -1 : paths.indexOf(selection.cursor);
      const next =
        from === -1
          ? down
            ? 0
            : paths.length - 1
          : Math.min(paths.length - 1, Math.max(0, from + (down ? 1 : -1)));
      const path = paths[next];
      // Already at the end of the list: nothing to move to, and re-selecting
      // the same row would collapse a Shift-extended selection back to one.
      if (path == null || path === selection.cursor) return;
      guardedSelectRow(path, {
        shiftKey: ev.shiftKey,
        metaKey: false,
        ctrlKey: false,
      });
      // Offscreen rows need not have a DOM node: the table knows their offsets.
      resultsTableRef.current?.scrollToPath(path);
    },
    () => shortcutOptions(),
  );
  // Ctrl/Cmd+A selects every track; Ctrl/Cmd+Shift+A — there's no single
  // conventional shortcut for "deselect all", but Shift reversing a
  // shortcut's meaning is a common enough pattern (undo/redo, browsers'
  // reopen-tab) to read as "the opposite of Select all" rather than an
  // arbitrary binding. Both go through the same guards as their toolbar
  // buttons (`guardedSelectAll`/`guardedDeselectAll`), so an unsaved tag
  // edit gets the same "discard changes?" prompt from the keyboard as it
  // does from a click.
  useGlobalShortcut(
    () => (ev) => {
      if (!(ev.metaKey || ev.ctrlKey) || ev.key.toLowerCase() !== "a") return;
      ev.preventDefault();
      if (ev.shiftKey) guardedDeselectAll();
      else guardedSelectAll();
    },
    () => shortcutOptions(),
  );
  return { deleteRow, reset };
}
