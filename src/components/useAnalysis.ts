import { batch, createMemo, createSignal } from "solid-js";
// Manual display order drives exports and stays independent of path sorting.
import { renameAlbumEvidencePath } from "../albumEvidence";
import * as api from "../api";
import type { FolderReport, Progress, SpectrogramColor, SpectrogramSize } from "../types";
export interface UseAnalysisArgs {
  onToast: (msg: string, kind?: "info" | "error") => void;
  onFilesChanged: (present: Set<string>) => void;
  onFilesRefreshed: (paths: string[]) => void;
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
  const [loadedFromReport, setLoadedFromReport] = createSignal(false);
  const [reportPath, setReportPath] = createSignal<string | null>(null);
  const [keepResultsWhileBusy, setKeepResultsWhileBusy] = createSignal(false);
  const userCancelled = { current: false };
  const orderedFiles = createMemo(() => {
    const current = report();
    if (!current) return [];
    const byPath = new Map(current.files.map((f) => [f.path, f]));
    return displayOrder()
      .map((p) => byPath.get(p))
      .filter((f): f is FolderReport["files"][number] => f != null);
  });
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
    if (!busy() || cancelling()) return;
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
  const analyze = async (paths: string[]) => {
    if (busy() || paths.length === 0) return;
    startTask("Analyzing…");
    try {
      const existing = report()?.files ?? [];
      const {
        report: fresh,
        skipped,
        cancelled,
        album_updates,
      } = await api.analyzePaths(paths, existing);
      const filesByPath = new Map(
        existing.map((file) => [
          file.path,
          Object.prototype.hasOwnProperty.call(album_updates, file.path)
            ? { ...file, album_loudness: album_updates[file.path] }
            : file,
        ]),
      );
      const refreshed: string[] = [];
      for (const file of fresh.files) {
        if (filesByPath.has(file.path)) refreshed.push(file.path);
        filesByPath.set(file.path, file);
      }
      const completed = fresh.files.length;
      const added = completed - refreshed.length;
      if (completed || Object.keys(album_updates).length > 0) {
        const files = [...filesByPath.values()].sort((a, b) => a.path.localeCompare(b.path));
        applyReport(
          {
            root: report()?.root ?? fresh.root,
            files,
            has_flac: files.some((f) => f.flac_md5 != null),
          },
          [...new Set([...targets(), ...paths])],
        );
      }
      if (refreshed.length) props.onFilesRefreshed(refreshed);
      if (added) {
        setLoadedFromReport(false);
        setReportPath(null);
      }
      const count = `${completed} ${completed === 1 ? "file" : "files"}`;
      if (cancelled) {
        props.onToast(
          completed ? `Analysis cancelled — kept ${count} from this scan.` : "Analysis cancelled.",
        );
      } else if (refreshed.length) {
        props.onToast(
          `Updated ${refreshed.length} · Added ${added} — ${filesByPath.size} in the list.`,
        );
      } else {
        props.onToast(
          completed
            ? `Added ${count} — ${filesByPath.size} in the list.`
            : `All ${skipped} files are already in the list.`,
        );
      }
    } catch (e) {
      props.onToast(
        userCancelled.current ? "Analysis cancelled." : String(e),
        userCancelled.current ? "info" : "error",
      );
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };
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
  /// Keep the recorded measurements when repointing a saved path.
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
      const message = s.cancelled
        ? `Spectrograms cancelled — ${s.rendered}/${s.total} rendered${failures}.`
        : `Rendered ${s.rendered}/${s.total} spectrograms${failures}.`;
      if (s.errors.length > 0) {
        setSpectrogramReport({ message, errors: s.errors, directories: s.spectrogram_dirs });
      } else {
        props.onToast(message);
      }
    } catch (e) {
      setSpectrogramReport({
        message: "Spectrogram generation could not finish.",
        errors: [String(e)],
        directories: [],
      });
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  };
  /// Remove rows in one update so display order and selection follow the same list.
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
    const files = current.files.map((file) => {
      const album_loudness = renameAlbumEvidencePath(file.album_loudness, oldPath, newPath);
      if (file.path === oldPath) {
        return { ...file, path: newPath, file_name: newFileName, album_loudness };
      }
      return album_loudness === file.album_loudness ? file : { ...file, album_loudness };
    });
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
