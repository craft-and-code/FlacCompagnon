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
  const [spectrogramReport, setSpectrogramReport] = createSignal<{
    message: string;
    errors: string[];
    directories: string[];
  } | null>(null);
  // Imported listings can refer to files that have moved since analysis.
  const [loadedFromReport, setLoadedFromReport] = createSignal(false);
  // Store the imported report's path so relocation can update it on disk.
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
  /// Keep the saved display order verbatim when importing a report.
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
    const complete = Math.min(p.current, p.total);
    const position = p.file ? Math.min(complete + 1, p.total) : complete;
    setProgressPercent(p.total > 0 ? Math.round((complete / p.total) * 100) : 0);
    setProgressLabel(`${verb} ${position}/${p.total}${p.file ? ` — ${p.file}` : ""}`);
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
    setSpectrogramReport(null);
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
  /// Mark imported listings so `useMissingFiles` checks their saved paths.
  const loadReport = async (path: string) => {
    if (busy()) return;
    startTask("Loading report…");
    try {
      const loaded = await api.loadReport(path);
      const order = loaded.files.map((f) => f.path);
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
    const paths = orderedFiles().map((file) => file.path);
    if (busy() || paths.length === 0) return;
    setSpectrogramReport(null);
    startTask(
      size === "full" ? "Rendering full-size spectrograms…" : "Rendering spectrograms…",
      true,
    ); // keep the table visible
    try {
      const s = await api.generateSpectrograms(paths, size, color);
      const failures = s.failed ? ` (${s.failed} failed)` : "";
      const message = userCancelled.current
        ? `Spectrograms cancelled — ${s.rendered}/${s.total} rendered${failures}.`
        : `Rendered ${s.rendered}/${s.total} spectrograms${failures}.`;
      if (s.errors.length > 0) {
        setSpectrogramReport({ message, errors: s.errors, directories: s.spectrogram_dirs });
      } else {
        props.onToast(message);
      }
    } catch (e) {
      if (userCancelled.current || String(e).includes("cancelled")) {
        props.onToast("Spectrogram generation cancelled.");
      } else {
        setSpectrogramReport({
          message: "Spectrogram generation could not finish.",
          errors: [String(e)],
          directories: [],
        });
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
  /// Keep the renamed row in place. Apply the report in one batch so the
  /// selection can migrate to the new path without seeing a pruned row first.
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
    get spectrogramReport() {
      return spectrogramReport();
    },
    dismissSpectrogramReport: () => setSpectrogramReport(null),
    cancelTask,
    removeFile,
    renameFile,
    removeFiles,
    reset,
  };
}
