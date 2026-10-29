import { batch, createMemo, createSignal } from "solid-js";
// The analysis session: what's been analyzed, in what order it's shown, and
// the busy/progress state of whatever backend task is running.
//
// Display order is kept separate from `report.files` (which the backend
// returns path-sorted) because dragging rows rearranges it, and that manual
// order is what CSV/JSON/M3U exports use — "the order you see is the order you
// get". Re-analyzing keeps it: existing rows stay put, new files are appended.
import * as api from "../api";
import type { FolderReport, Progress, SpectrogramColor, SpectrogramSize } from "../types";
export interface UseAnalysisArgs {
  onToast: (msg: string, kind?: "info" | "error") => void;
  /// Called with the paths that vanished, so caches and the selection can drop
  /// them.
  onFilesChanged: (present: Set<string>) => void;
}
export function useAnalysis(props: UseAnalysisArgs) {
  const [report, setReport] = createSignal<FolderReport | null>(null);
  const [targets, setTargets] = createSignal<string[]>([]);
  const [displayOrder, setDisplayOrder] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [progressLabel, setProgressLabel] = createSignal("Working…");
  const [progressPercent, setProgressPercent] = createSignal(0);
  const [cancelling, setCancelling] = createSignal(false);
  // True when the current listing came from a reloaded `.json` report rather
  // than from analyzing files. Only that case can hold paths whose files have
  // moved since — a fresh analysis just opened every one of them.
  const [loadedFromReport, setLoadedFromReport] = createSignal(false);
  // Where that report was read from, so its file can be updated in place after
  // the listing has been repointed at moved files. `null` for a listing that
  // never came from a report — there is nothing to overwrite then.
  const [reportPath, setReportPath] = createSignal<string | null>(null);
  // Spectrogram rendering works on files already listed, so the table stays up
  // while it runs; an analysis replaces the list, so it doesn't.
  const [keepResultsWhileBusy, setKeepResultsWhileBusy] = createSignal(false);
  // Read inside catch blocks to tell "the user cancelled" from a real failure.
  const userCancelled = { current: false };
  /// `report.files` in display order — the single source of truth for anything
  /// that needs "what the table shows".
  const orderedFiles = createMemo(() => {
    const current = report();
    if (!current) return [];
    const byPath = new Map(current.files.map((f) => [f.path, f]));
    return displayOrder()
      .map((p) => byPath.get(p))
      .filter((f): f is FolderReport["files"][number] => f != null);
  });
  /// `explicitOrder` replaces the display order outright instead of merging
  /// into it — used when re-importing a saved report, whose file order *is* a
  /// display order the user arranged before exporting. Without it the imported
  /// rows would be treated like freshly analyzed ones and re-sorted by path,
  /// silently discarding the arrangement the export was made to preserve.
  const applyReport = (next: FolderReport, nextTargets: string[], explicitOrder?: string[]) =>
    batch(() => {
      const present = new Set(next.files.map((f) => f.path));
      setReport(next);
      setTargets(nextTargets);
      setDisplayOrder((prev) => {
        if (explicitOrder) return explicitOrder.filter((p) => present.has(p));
        const kept = prev.filter((p) => present.has(p));
        const known = new Set(kept);
        const fresh = next.files
          .map((f) => f.path)
          .filter((p) => !known.has(p))
          .sort((a, b) => a.localeCompare(b));
        return [...kept, ...fresh];
      });
      props.onFilesChanged(present);
    });
  const startTask = (label: string, keepResults = false) => {
    userCancelled.current = false;
    setCancelling(false);
    setKeepResultsWhileBusy(keepResults);
    setBusy(true);
    setProgressLabel(label);
    setProgressPercent(0);
  };
  const updateProgress = (p: Progress, verb: string) => {
    setProgressPercent(p.total > 0 ? Math.round((p.current / p.total) * 100) : 0);
    setProgressLabel(
      p.file ? `${verb} ${p.current + 1}/${p.total} — ${p.file}` : `${verb} ${p.total}/${p.total}`,
    );
  };
  const cancelTask = async () => {
    if (!busy()) return;
    userCancelled.current = true;
    setCancelling(true);
    setProgressLabel("Cancelling…");
    try {
      await api.cancelTask();
    } catch {
      /* ignore */
    }
  };
  const reset = () => {
    setReport(null);
    setTargets([]);
    setDisplayOrder([]);
    setLoadedFromReport(false);
    setReportPath(null);
    props.onFilesChanged(new Set());
  };
  /// Analyze `paths`, adding to the current list rather than replacing it.
  const analyze = async (paths: string[]) => {
    if (busy() || paths.length === 0) return;
    startTask("Analyzing…");
    try {
      const fresh = await api.analyzePaths(paths);
      // Merge: keep everything already listed, append what's new.
      const existing = report()?.files ?? [];
      const known = new Set(existing.map((f) => f.path));
      const added = fresh.files.filter((f) => !known.has(f.path));
      const merged: FolderReport = {
        root: report()?.root ?? fresh.root,
        files: [...existing, ...added].sort((a, b) => a.path.localeCompare(b.path)),
        has_flac: [...existing, ...added].some((f) => f.flac_md5 != null),
      };
      const nextTargets = [...targets()];
      for (const t of paths) if (!nextTargets.includes(t)) nextTargets.push(t);
      applyReport(merged, nextTargets);
      setLoadedFromReport(false);
      setReportPath(null);
      props.onToast(
        `Added ${added.length} ${added.length === 1 ? "file" : "files"} — ${merged.files.length} in the list.`,
      );
    } catch (e) {
      // Nothing was rendered on cancel or failure (e.g. a dropped file that
      // isn't a supported format) — whatever was on screen before stays.
      if (userCancelled.current || String(e).includes("cancelled")) {
        props.onToast(
          (report()?.files.length ?? 0) > 0
            ? "Analysis cancelled — kept the existing list."
            : "Analysis cancelled.",
        );
      } else {
        props.onToast(String(e), "error");
      }
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };
  /// Re-import a previously-saved JSON report without re-analyzing any audio.
  ///
  /// Flagged as such (`loadedFromReport`) because it is the one path where the
  /// listing's file paths were not just read from disk: they were recorded
  /// whenever the report was saved, and the files may have moved since. That
  /// is what `useMissingFiles` keys its automatic check on.
  const loadReport = async (path: string) => {
    if (busy()) return;
    startTask("Loading report…");
    try {
      const loaded = await api.loadReport(path);
      const order = loaded.files.map((f) => f.path);
      // Targets come from the report's own paths so "Generate spectrograms"
      // and further drops keep working, same as after a normal folder drop.
      // The same list doubles as the display order — see `applyReport`.
      applyReport(loaded, order, order);
      setLoadedFromReport(true);
      setReportPath(path);
      props.onToast(
        `Loaded ${loaded.files.length} ${loaded.files.length === 1 ? "file" : "files"} from report.`,
      );
    } catch (e) {
      props.onToast(String(e), "error");
    } finally {
      setBusy(false);
    }
  };
  /// Repoint the listing at files that moved.
  ///
  /// Only `path` changes — every measurement in the row was made on this exact
  /// audio and is still true of it, so re-analyzing would be a waste and would
  /// also throw away a report the user may have loaded precisely because
  /// re-analyzing is expensive. `file_name` is left alone too: relocation
  /// matches on it, so it cannot have changed.
  const relocateFiles = (
    moves: {
      from: string;
      to: string;
    }[],
  ) => {
    if (moves.length === 0) return;
    const remap = new Map(moves.map((m) => [m.from, m.to]));
    const move = (p: string) => remap.get(p) ?? p;
    setReport((prev) =>
      prev == null
        ? prev
        : { ...prev, files: prev.files.map((f) => ({ ...f, path: move(f.path) })) },
    );
    setTargets((prev) => prev.map(move));
    setDisplayOrder((prev) => prev.map(move));
  };
  const generateSpectrograms = async (
    size: SpectrogramSize = "half",
    color: SpectrogramColor = "green",
  ) => {
    if (busy() || targets().length === 0) return;
    startTask(
      size === "full" ? "Rendering full-size spectrograms…" : "Rendering spectrograms…",
      true,
    ); // keep the table visible
    try {
      const s = await api.generateSpectrograms(targets(), size, color);
      if (userCancelled.current) {
        props.onToast(`Spectrograms cancelled — ${s.rendered}/${s.total} rendered.`);
      } else {
        props.onToast(
          `Rendered ${s.rendered}/${s.total} spectrograms${s.failed ? ` (${s.failed} failed)` : ""}.`,
          s.failed ? "error" : "info",
        );
      }
    } catch (e) {
      if (userCancelled.current || String(e).includes("cancelled")) {
        props.onToast("Spectrogram generation cancelled.");
      } else {
        props.onToast(String(e), "error");
      }
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };
  /// Remove one or more rows from the list at once (they are not deleted from
  /// disk). Multiple removals must go through a single `applyReport` call:
  /// calling `removeFile` in a loop reads the same stale `report` closure on
  /// every iteration, so only the last call's result survives `setReport`,
  /// and the display-order "fresh files" logic then mistakes the
  /// already-removed earlier paths for newly-appeared ones and re-appends
  /// them at the bottom instead of dropping them.
  const removeFiles = (paths: string[]) => {
    const current = report();
    if (!current || paths.length === 0) return;
    const toRemove = new Set(paths);
    const files = current.files.filter((f) => !toRemove.has(f.path));
    applyReport({ ...current, files, has_flac: files.some((f) => f.flac_md5 != null) }, targets());
  };
  const removeFile = (path: string) => removeFiles([path]);
  /// Reflects a successful on-disk rename in the file list: the row at
  /// `oldPath` becomes `newPath`/`newFileName`, in the exact same spot in
  /// `displayOrder` — nothing else about the row changes, since renaming
  /// doesn't touch the audio or its tags. Goes through `applyReport` (rather
  /// than a hand-rolled `setReport`/`setDisplayOrder` pair) so
  /// `onFilesChanged` fires with the new path already in `present`, which is
  /// what lets `App.tsx` migrate the selection to `newPath` in the same tick
  /// instead of it briefly reading as pruned.
  const renameFile = (oldPath: string, newPath: string, newFileName: string) => {
    const current = report();
    if (!current) return;
    const files = current.files.map((f) =>
      f.path === oldPath ? { ...f, path: newPath, file_name: newFileName } : f,
    );
    const order = displayOrder().map((p) => (p === oldPath ? newPath : p));
    applyReport({ ...current, files }, targets(), order);
  };
  return {
    get report() {
      return report();
    },
    get targets() {
      return targets();
    },
    get displayOrder() {
      return displayOrder();
    },
    get orderedFiles() {
      return orderedFiles();
    },
    get busy() {
      return busy();
    },
    get cancelling() {
      return cancelling();
    },
    get keepResultsWhileBusy() {
      return keepResultsWhileBusy();
    },
    get progressLabel() {
      return progressLabel();
    },
    get progressPercent() {
      return progressPercent();
    },
    setDisplayOrder,
    updateProgress,
    analyze,
    loadReport,
    get loadedFromReport() {
      return loadedFromReport();
    },
    get reportPath() {
      return reportPath();
    },
    relocateFiles,
    generateSpectrograms,
    cancelTask,
    removeFile,
    renameFile,
    removeFiles,
    reset,
  };
}
