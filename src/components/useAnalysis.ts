import { batch, createMemo, createSignal } from "solid-js";
// Manual display order drives exports and stays independent of path sorting.
import { removeRowsKeepingAlbumEvidence, repointAlbumEvidencePaths } from "../albumEvidence";
import * as api from "../api";
import { useAnalysisChecks } from "../preferences/analysisChecks";
import { baseName } from "../format";
import type { FolderReport, Progress, ProgressTask, Relocation } from "../types";
import { filesInDisplayOrder, mergeAnalysisReport } from "./analysisReport";
import { useAlbumMeasurement } from "./useAlbumMeasurement";
import { useMd5Signing } from "./useMd5Signing";
import { usePdfReport } from "./usePdfReport";
import { useSpectrogramGeneration } from "./useSpectrogramGeneration";
import { useBatchCancellation } from "./useBatchCancellation";
import { useAnalysisMonitor } from "./useAnalysisMonitor";
import type { ScanOutcome } from "./dockStatus";
export interface UseAnalysisArgs {
  onToast: (msg: string, kind?: "info" | "error") => void;
  onFilesChanged: (present: Set<string>) => void;
  onFilesRefreshed: (paths: string[]) => void;
  /// An analysis batch has ended.
  onScanFinished?: (outcome: ScanOutcome, imported: number) => void;
}
type Task = ProgressTask | "album" | "report" | "signature" | "signature-refresh";
const progressVerbs = {
  analysis: "Analyzing",
  spectrogram: "Rendering",
  pdf: "Drawing PDF charts",
  signature: "Adding MD5 signatures",
  "signature-refresh": "Refreshing MD5 results",
};

export function useAnalysis(props: UseAnalysisArgs) {
  const checks = useAnalysisChecks();
  const [report, setReport] = createSignal<FolderReport | null>(null);
  const [targets, setTargets] = createSignal<string[]>([]);
  const [displayOrder, setDisplayOrder] = createSignal<string[]>([]);
  const [task, setTask] = createSignal<Task | null>(null);
  const monitor = useAnalysisMonitor(() => task() === "analysis");
  const busy = () => task() != null;
  const canCancel = () => busy() && task() !== "report";
  const { cancelling, cancel: cancelTask, settle } = useBatchCancellation(canCancel, (message) =>
    props.onToast(message, "error"),
  );
  const [progressLabel, setProgressLabel] = createSignal("Working…");
  const [progressPercent, setProgressPercent] = createSignal<number | null>(0);
  const [reportLoadVersion, setReportLoadVersion] = createSignal(0);
  const [reportPath, setReportPath] = createSignal<string | null>(null);
  const [importError, setImportError] = createSignal<string | null>(null);
  const showImportError = (error: unknown) =>
    setImportError(error instanceof Error ? error.message : String(error));
  const orderedFiles = createMemo(() => filesInDisplayOrder(report(), displayOrder()));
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
  const startTask = (kind: Task, label: string) =>
    batch(() => {
      setProgressLabel(label);
      setProgressPercent(kind === "album" || kind === "report" ? null : 0);
      setTask(kind);
    });
  const finishTask = (completed?: () => void) =>
    settle(() => {
      setTask(null);
      completed?.();
    });
  const updateProgress = (p: Progress, source: ProgressTask | "signature") => {
    const active = task();
    const progressTask = active === "signature-refresh" && source === "analysis" ? active : source;
    if (active !== progressTask) return;
    const verb = progressVerbs[progressTask];
    const complete = Math.min(p.current, p.total);
    const position = p.file ? Math.min(complete + 1, p.total) : complete;
    const percent = p.total > 0 ? Math.round((complete / p.total) * 100) : 0;
    batch(() => {
      setProgressPercent(source === "analysis" ? Math.min(99, percent) : percent);
      setProgressLabel(`${verb} ${position}/${p.total}${p.file ? ` — ${p.file}` : ""}`);
    });
  };
  const reset = () =>
    batch(() => {
      setReport(null);
      setTargets([]);
      setDisplayOrder([]);
      setReportPath(null);
      spectrograms.dismiss();
      setImportError(null);
      props.onFilesChanged(new Set());
    });
  const analyze = async (paths: string[], kind: "analysis" | "signature-refresh" = "analysis") => {
    if (busy() || paths.length === 0) return;
    setImportError(null);
    startTask(kind, `${progressVerbs[kind]}…`);
    const previous = report();
    const nextTargets = [...new Set([...targets(), ...paths])];
    let outcome: ScanOutcome = "failed";
    let imported = 0;
    try {
      // Re-encoding changes the file's fingerprint. Refresh the full report, including MD5.
      const analyses = kind === "signature-refresh" ? null : checks.forRequest();
      const result = await api.analyzePaths(paths, previous?.files ?? [], analyses);
      const { added, refreshed, report: merged } = mergeAnalysisReport(previous, result);
      batch(() => {
        if (added) setReportPath(null);
        if (result.report.files.length || Object.keys(result.album_updates).length > 0) {
          applyReport(merged, nextTargets);
        }
        if (refreshed.length) props.onFilesRefreshed(refreshed);
      });
      const completed = result.report.files.length;
      const count = `${completed} ${completed === 1 ? "file" : "files"}`;
      outcome = result.cancelled ? "cancelled" : "done";
      imported = added;
      if (result.cancelled) {
        props.onToast(completed ? `Analysis cancelled — kept ${count} from this scan.` : "Analysis cancelled.");
      } else if (refreshed.length) {
        props.onToast(`Updated ${refreshed.length} · Added ${added} — ${merged.files.length} in the list.`);
      } else if (completed) {
        props.onToast(`Added ${count} — ${merged.files.length} in the list.`);
      } else if (result.skipped) {
        props.onToast(`All ${result.skipped} files are already in the list.`);
      } else {
        props.onToast("No supported audio files found.");
      }
    } catch (e) {
      showImportError(e);
    } finally {
      await finishTask(() => props.onScanFinished?.(outcome, imported));
    }
  };
  const taskOptions = (kind: Task, label: string) => ({
    busy,
    report,
    setReport,
    start: () => startTask(kind, label),
    finish: finishTask,
    onProgressLabel: setProgressLabel,
    onToast: props.onToast,
  });
  const measureAlbumLoudness = useAlbumMeasurement(
    taskOptions("album", "Preparing album loudness…"),
  );
  const savePdfReport = usePdfReport(taskOptions("pdf", "Preparing PDF report…"));
  const md5Signing = useMd5Signing({
    ...taskOptions("signature", "Preparing MD5 signatures…"),
    onProgress: ({ position, total, file }) =>
      updateProgress({ current: position - 1, total, file }, "signature"),
    reanalyze: (paths) => analyze(paths, "signature-refresh"),
  });
  const loadReport = async (path: string) => {
    if (busy()) return;
    setImportError(null);
    startTask("report", "Loading report…");
    try {
      const loaded = await api.loadReport(path);
      const order = loaded.files.map((f) => f.path);
      batch(() => {
        applyReport(loaded, order, order);
        setReportPath(path);
        setReportLoadVersion((version) => version + 1);
      });
      props.onToast(
        `Loaded ${loaded.files.length} ${loaded.files.length === 1 ? "file" : "files"} from report.`,
      );
    } catch (e) {
      showImportError(e);
    } finally {
      await finishTask();
    }
  };
  /// Relocated measurements are historical until the new files are analyzed.
  const relocateFiles = (moves: Relocation[]) => {
    const current = report();
    if (!current || moves.length === 0) return;
    const remap = new Map(moves.map(({ from, to }) => [from, to]));
    const move = (path: string) => remap.get(path) ?? path;
    const files = current.files.map((file) => {
      const album_loudness = repointAlbumEvidencePaths(file.album_loudness, remap);
      const path = move(file.path);
      if (path !== file.path) {
        return { ...file, path, file_name: baseName(path), album_loudness };
      }
      return album_loudness === file.album_loudness ? file : { ...file, album_loudness };
    });
    applyReport({ ...current, files }, [...new Set(targets().map(move))], displayOrder().map(move));
  };
  const spectrograms = useSpectrogramGeneration({
    busy,
    paths: () => orderedFiles().map((file) => file.path),
    start: (label) => startTask("spectrogram", label),
    finish: finishTask,
    onToast: props.onToast,
  });
  /// Remove rows in one update so display order and selection follow the same list.
  const removeFiles = (paths: string[]) => {
    const current = report();
    if (!current || paths.length === 0) return;
    const files = removeRowsKeepingAlbumEvidence(current.files, new Set(paths));
    if (files.length === 0) {
      reset();
    } else {
      applyReport({ ...current, files, has_flac: files.some((f) => f.flac_md5 != null) }, targets());
    }
  };
  /// Keep the renamed row in place. Apply the report in one batch so the
  /// selection can migrate to the new path without seeing a pruned row first.
  const renameFile = (oldPath: string, newPath: string, newFileName: string) => {
    const current = report();
    if (!current) return;
    const remap = new Map([[oldPath, newPath]]);
    const files = current.files.map((file) => {
      const album_loudness = repointAlbumEvidencePaths(file.album_loudness, remap);
      if (file.path === oldPath) {
        return { ...file, path: newPath, file_name: newFileName, album_loudness };
      }
      return album_loudness === file.album_loudness ? file : { ...file, album_loudness };
    });
    const repoint = (path: string) => remap.get(path) ?? path;
    applyReport(
      { ...current, files },
      [...new Set(targets().map(repoint))],
      displayOrder().map(repoint),
    );
  };
  return {
    checks,
    monitor,
    get report() {
      return report();
    },
    get targets() {
      return targets();
    },
    get orderedFiles() {
      return orderedFiles();
    },
    get busy() {
      return busy();
    },
    get canCancel() {
      return canCancel();
    },
    get cancelling() {
      return cancelling();
    },
    get keepResultsWhileBusy() {
      return task() === "album" || task() === "spectrogram" || task() === "pdf" || task() === "signature" || task() === "signature-refresh";
    },
    get importError() {
      return importError();
    },
    get measuringAlbum() {
      return task() === "album";
    },
    get progressLabel() {
      return cancelling() ? "Cancelling…" : progressLabel();
    },
    get progressPercent() {
      const active = task() === "analysis" ? monitor.dashboard() : null;
      if (!active) return progressPercent();
      return active.status.phase === "analyzing" ? active.estimate.percent : null;
    },
    setDisplayOrder,
    updateProgress,
    analyze,
    measureAlbumLoudness,
    savePdfReport,
    md5Signing,
    loadReport,
    get reportLoadVersion() {
      return reportLoadVersion();
    },
    get reportPath() {
      return reportPath();
    },
    relocateFiles,
    generateSpectrograms: spectrograms.generate,
    get spectrogramReport() {
      return spectrograms.report;
    },
    dismissSpectrogramReport: spectrograms.dismiss,
    cancelTask,
    renameFile,
    removeFiles,
    reset,
  };
}
