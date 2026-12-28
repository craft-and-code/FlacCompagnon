import { batch, createSignal } from "solid-js";
// Manual display order drives exports and stays independent of path sorting.
import * as api from "../api";
import { fmtFileCount } from "../format";
import { useAnalysisChecks } from "../preferences/analysisChecks";
import type { Progress, ProgressTask } from "../types";
import { mergeAnalysisReport } from "./analysisReport";
import { useAlbumMeasurement } from "./useAlbumMeasurement";
import { useMd5Signing } from "./useMd5Signing";
import { useExportPreview } from "../inspection/previewStream";
import { usePdfReport } from "./usePdfReport";
import { useSpectrogramGeneration } from "./useSpectrogramGeneration";
import { useFileListing } from "./useFileListing";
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
type Task = ProgressTask | "album" | "report" | "open" | "signature" | "signature-refresh";
const progressVerbs = {
  analysis: "Analyzing",
  spectrogram: "Rendering",
  pdf: "Drawing PDF charts",
  signature: "Adding MD5 signatures",
  "signature-refresh": "Refreshing MD5 results",
};

export function useAnalysis(props: UseAnalysisArgs) {
  const checks = useAnalysisChecks();
  const listing = useFileListing(props.onFilesChanged);
  const { report, setReport, orderedFiles, targets, applyReport } = listing;
  const [tagsOnly, setTagsOnly] = createSignal(false);
  const [task, setTask] = createSignal<Task | null>(null);
  const monitor = useAnalysisMonitor(() => task() === "analysis");
  const busy = () => task() != null;
  const canCancel = () => busy() && task() !== "report" && task() !== "open";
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
  const startTask = (kind: Task, label: string) =>
    batch(() => {
      setProgressLabel(label);
      setProgressPercent(kind === "album" || kind === "report" || kind === "open" ? null : 0);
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
    if (source === "pdf" && p.current === p.total && !p.file) {
      batch(() => {
        setProgressLabel("Writing PDF report…");
        setProgressPercent(null);
      });
      return;
    }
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
      listing.clear();
      setTagsOnly(false);
      setReportPath(null);
      spectrograms.dismiss();
      setImportError(null);
    });
  const analyze = async (paths: string[], kind: "analysis" | "signature-refresh" = "analysis") => {
    if (busy() || tagsOnly() || paths.length === 0) return;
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
      const count = fmtFileCount(completed);
      outcome = result.cancelled ? "cancelled" : "done";
      imported = added;
      if (result.cancelled) {
        props.onToast(completed ? `Analysis cancelled — kept ${count} from this scan.` : "Analysis cancelled.");
      } else if (refreshed.length) {
        props.onToast(`Updated ${refreshed.length} · Added ${added} — ${merged.files.length} in the list.`);
      } else if (completed) {
        props.onToast(`Added ${count} — ${merged.files.length} in the list.`);
      } else if (result.skipped) {
        props.onToast(result.skipped === 1
          ? "This file is already in the list."
          : `All ${result.skipped} files are already in the list.`);
      } else {
        props.onToast("No supported audio files found.");
      }
    } catch (e) {
      showImportError(e);
    } finally {
      await finishTask(() => props.onScanFinished?.(outcome, imported));
    }
  };
  const openFiles = async (paths: string[]) => {
    if (busy() || paths.length === 0 || (orderedFiles().length && !tagsOnly())) return;
    setImportError(null);
    startTask("open", "Opening audio files…");
    try {
      const fresh = await api.openAudioPaths(paths);
      const known = new Set(orderedFiles().map((file) => file.path));
      const added = fresh.files.filter((file) => !known.has(file.path));
      if (added.length) {
        batch(() => {
          setTagsOnly(true);
          setReportPath(null);
          applyReport(
            { ...fresh, root: report()?.root ?? fresh.root, files: [...orderedFiles(), ...added] },
            [...new Set([...targets(), ...paths])],
          );
        });
      }
      props.onToast(added.length
        ? `Opened ${fmtFileCount(added.length)} without analysis.`
        : "These files are already in the list.");
    } catch (error) {
      showImportError(error);
    } finally {
      await finishTask();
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
  const exports = useExportPreview();
  const savePdfReport = usePdfReport({
    ...taskOptions("pdf", "Preparing PDF report…"),
    withPreview: exports.run,
  });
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
        setTagsOnly(false);
        setReportLoadVersion((version) => version + 1);
      });
      props.onToast(`Loaded ${fmtFileCount(loaded.files.length)} from report.`);
    } catch (e) {
      showImportError(e);
    } finally {
      await finishTask();
    }
  };
  const spectrograms = useSpectrogramGeneration({
    withPreview: exports.run,
    busy,
    paths: () => orderedFiles().map((file) => file.path),
    start: (label) => startTask("spectrogram", label),
    finish: finishTask,
    onToast: props.onToast,
  });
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
      return task() === "open" || task() === "album" || task() === "spectrogram" || task() === "pdf" || task() === "signature" || task() === "signature-refresh";
    },
    get importError() {
      return importError();
    },
    get measuringAlbum() {
      return task() === "album";
    },
    get openingFiles() {
      return task() === "open";
    },
    get progressLabel() {
      return cancelling() ? "Cancelling…" : progressLabel();
    },
    get progressPercent() {
      const active = task() === "analysis" ? monitor.dashboard() : null;
      if (!active) return progressPercent();
      return active.status.phase === "analyzing" ? active.estimate.percent : null;
    },
    setDisplayOrder: listing.setDisplayOrder,
    tagsOnly,
    openFiles,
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
    relocateFiles: listing.relocateFiles,
    generateSpectrograms: spectrograms.generate,
    spectrogramPreview: exports.preview,
    get spectrogramReport() {
      return spectrograms.report;
    },
    dismissSpectrogramReport: spectrograms.dismiss,
    cancelTask,
    renameFile: listing.renameFile,
    removeFiles: (paths: string[]) => {
      if (listing.removeFiles(paths)) reset();
    },
    reset,
  };
}
