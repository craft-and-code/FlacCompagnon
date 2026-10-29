import { createSignal, type Accessor, type Setter } from "solid-js";
import type { MutableRef } from "../handles";
import type { TagPanelHandle } from "./TagPanel";
import type { SelectionModifiers, useSelection } from "./useSelection";

interface Options {
  selection: ReturnType<typeof useSelection>;
  orderedPaths: Accessor<string[]>;
  tagPanelRef: MutableRef<TagPanelHandle | null>;
  setEditingPath: Setter<string | null>;
}

/** Confirm before a selection or identity change can retire an unsaved tag draft. */
export function createSelectionActions({
  selection,
  orderedPaths,
  tagPanelRef,
  setEditingPath,
}: Options) {
  const [pendingAction, setPendingAction] = createSignal<(() => void) | null>(null);
  const guard = (run: () => void, discards = true) => {
    if (discards && tagPanelRef.current?.isDirty()) setPendingAction(() => run);
    else run();
  };
  const guardedSelectRow = (path: string, event: SelectionModifiers) => {
    const unchanged =
      !event.shiftKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      selection.selectedPaths.length === 1 &&
      selection.selectedPaths[0] === path;
    guard(() => selection.selectRow(path, event), !unchanged);
  };
  const guardedSelectAll = () => {
    if (orderedPaths().length) guard(selection.selectAll);
  };
  const guardedDeselectAll = () => {
    if (selection.selectedPaths.length) guard(selection.clearSelection);
  };
  const guardedInvertSelection = () => {
    if (orderedPaths().length) guard(selection.invertSelection);
  };
  const guardedStartRename = (path: string) => guard(() => setEditingPath(path));
  const cancelRename = () => setEditingPath(null);
  const confirmPendingAction = () => {
    const pending = pendingAction();
    if (pending) {
      tagPanelRef.current?.discardEdits();
      pending();
    }
    setPendingAction(null);
  };
  return {
    pendingAction,
    setPendingAction,
    guardedSelectRow,
    guardedSelectAll,
    guardedDeselectAll,
    guardedInvertSelection,
    guardedStartRename,
    cancelRename,
    confirmPendingAction,
  };
}
