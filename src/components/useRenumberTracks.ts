import { createSignal } from "solid-js";
// Renumbers a multi-file selection: Track becomes 1..n in the order given,
// Track Total becomes n on every file. This is the one tag-writing flow that
// needs a *distinct* value per file — unlike the tag panel's bulk edit, which
// deliberately applies one shared value to the whole selection (see
// `useTagEditor`'s doc comment) — so it calls `write_tags_batch` once per
// file instead of once for the whole batch: there's no backend command for
// "different edits per path" yet, and this is a rare-enough action that N
// small round-trips isn't worth adding one for.
import * as api from "../api";
import type { FolderReport, TagEdits } from "../types";
import { emptyTagEdits } from "./tagWrites";
export interface UseRenumberTracksArgs {
  report: FolderReport | null;
  visibleSelectedPaths: string[];
  blocked: boolean;
  stage?: (paths: string[]) => void;
  /// Invalidates the caller's cached tags for these paths and re-reads them —
  /// the same callback the tag panel's Save passes as `onSaved`.
  onSaved: (paths: string[]) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function useRenumberTracks(props: UseRenumberTracksArgs) {
  const [busy, setBusy] = createSignal(false);
  const [confirmation, setConfirmation] = createSignal<{
    report: FolderReport;
    paths: string[];
  } | null>(null);
  /// `orderedPaths` must already be in the order the tracks should end up
  /// numbered in (the table's display order among the selection, not
  /// necessarily click order — see `useSelection`'s doc comment) — this only
  /// assigns 1..n to whatever order it's handed.
  const renumber = async (orderedPaths: string[]) => {
    setBusy(true);
    const total = orderedPaths.length;
    let written = 0;
    let failed = 0;
    let firstError: string | undefined;
    try {
      for (let i = 0; i < orderedPaths.length; i++) {
        const edits: TagEdits = {
          ...emptyTagEdits(),
          track: { Set: String(i + 1) },
          track_total: { Set: String(total) },
        };
        const path = orderedPaths[i];
        try {
          const summary = await api.writeTagsBatch([path], edits);
          written += summary.written;
          failed += summary.failed;
          firstError ??= summary.errors[0];
        } catch (error) {
          failed += 1;
          firstError ??= `${path}: ${String(error)}`;
        }
      }
      if (failed > 0) {
        props.onToast(
          `${written}/${total} tracks renumbered — ${failed} failed` +
            (firstError ? `. ${firstError}` : ""),
          "error",
        );
      } else {
        props.onToast(`${written} track${written === 1 ? "" : "s"} renumbered 1–${total}`);
      }
      props.onSaved(orderedPaths);
    } finally {
      setBusy(false);
    }
  };
  const open = () => {
    const paths = props.visibleSelectedPaths;
    if (props.blocked || busy() || !props.report || paths.length < 2) return;
    setConfirmation({ report: props.report, paths: [...paths] });
  };
  const cancel = () => setConfirmation(null);
  const confirm = () => {
    const target = confirmation();
    cancel();
    if (!target || busy()) return;
    if (props.blocked) {
      props.onToast("Wait for the current operation to finish before renumbering.", "error");
      return;
    }
    const visiblePaths = props.visibleSelectedPaths;
    if (
      target.report !== props.report ||
      target.paths.length !== visiblePaths.length ||
      target.paths.some((path, index) => path !== visiblePaths[index])
    ) {
      props.onToast(
        "The report, selection or order changed. Review the table and try again.",
        "error",
      );
      return;
    }
    if (props.stage) props.stage(target.paths);
    else void renumber(target.paths);
  };
  return {
    open,
    cancel,
    confirm,
    get confirmationCount() {
      return confirmation()?.paths.length ?? 0;
    },
    get busy() {
      return busy();
    },
  };
}
