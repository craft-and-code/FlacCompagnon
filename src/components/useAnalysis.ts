import { batch, createMemo, createSignal } from "solid-js";
// Manual display order drives exports and stays independent of path sorting.
import { repointAlbumEvidencePaths } from "../albumEvidence";
import * as api from "../api";
import { baseName } from "../format";
import type {
  AnalysisPreview,
  FolderReport,
  Progress,
  ProgressTask,
  Relocation,
  SpectrogramColor,
  SpectrogramSize,
} from "../types";
import { mergeAnalysisReport } from "./analysisReport";
import { useBatchCancellation } from "./useBatchCancellation";
export interface UseAnalysisArgs {
  onToast: (msg: string, kind?: "info" | "error") => void;
  onFilesChanged: (present: Set<string>) => void;
  onFilesRefreshed: (paths: string[]) => void;
}
export function useAnalysis(props: UseAnalysisArgs) {
  const [report, setReport] = createSignal<FolderReport | null>(null);
  const [targets, setTargets] = createSignal<string[]>([]);
  const [displayOrder, setDisplayOrder] = createSignal<string[]>([]);
  const [task, setTask] = createSignal<ProgressTask | "report" | null>(null);
  const busy = () => task() != null;
  const canCancel = () => busy() && task() !== "report";
  const { cancelling, cancel: cancelTask, settle } = useBatchCancellation(canCancel, (message) =>
    props.onToast(message, "error"),
  );
  const [progressLabel, setProgressLabel] = createSignal("Working…");
  const [progressPercent, setProgressPercent] = createSignal<number | null>(0);
  const [spectrogramReport, setSpectrogramReport] = createSignal<{
    message: string;
    errors: string[];
    directories: string[];
  } | null>(null);
  const [loadedFromReport, setLoadedFromReport] = createSignal(false);
  const [reportPath, setReportPath] = createSignal<string | null>(null);
  const [previewingResults, setPreviewingResults] = createSignal(false);
  const [measuringAlbum, setMeasuringAlbum] = createSignal(false);
  const [importError, setImportError] = createSignal<string | null>(null);
  const showImportError = (error: unknown) =>
    setImportError(error instanceof Error ? error.message : String(error));
  const [keepResultsWhileBusy, setKeepResultsWhileBusy] = createSignal(false);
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
  const startTask = (kind: ProgressTask | "report", label: string, keepResults = false) =>
    batch(() => {
      setKeepResultsWhileBusy(keepResults);
      setProgressLabel(label);
      setProgressPercent(kind === "report" ? null : 0);
      setTask(kind);
    });
  const finishTask = () =>
    settle(() => {
      setTask(null);
      setPreviewingResults(false);
      setMeasuringAlbum(false);
    });
  const updateProgress = (p: Progress, source: ProgressTask) => {
    if (task() !== source) return;
    const analyzing = source === "analysis";
    if (analyzing && (previewingResults() || measuringAlbum())) return;
    const verb = analyzing ? "Analyzing" : "Rendering";
    const complete = Math.min(p.current, p.total);
    const position = p.file ? Math.min(complete + 1, p.total) : complete;
    const percent = p.total > 0 ? Math.round((complete / p.total) * 100) : 0;
    batch(() => {
      setProgressPercent(analyzing ? Math.min(99, percent) : percent);
      setProgressLabel(`${verb} ${position}/${p.total}${p.file ? ` — ${p.file}` : ""}`);
    });
  };
  const reset = () => {
    setReport(null);
    setTargets([]);
    setDisplayOrder([]);
    setLoadedFromReport(false);
    setReportPath(null);
    setSpectrogramReport(null);
    setImportError(null);
    props.onFilesChanged(new Set());
  };
  const analyze = async (paths: string[]) => {
    if (busy() || paths.length === 0) return;
    setImportError(null);
    startTask("analysis", "Analyzing…");
    const previous = report();
    const nextTargets = [...new Set([...targets(), ...paths])];
    let acceptsUpdates = true;
    const publish = (update: AnalysisPreview) => {
      const merged = mergeAnalysisReport(previous, update);
      if (update.report.files.length || Object.keys(update.album_updates).length > 0) {
        applyReport(merged.report, nextTargets);
      }
      if (!previewingResults() && merged.refreshed.length) props.onFilesRefreshed(merged.refreshed);
      if (merged.added) {
        setLoadedFromReport(false);
        setReportPath(null);
      }
      return merged;
    };
    try {
      const result = await api.analyzePaths(paths, previous?.files ?? [], (update) => {
        if (!acceptsUpdates) return;
        batch(() => {
          switch (update.kind) {
            case "tracks_ready":
              if (update.report.files.length || previous?.files.length) {
                publish(update);
                setPreviewingResults(true);
                setKeepResultsWhileBusy(true);
                setProgressLabel("Preparing results…");
                setProgressPercent(null);
              }
              break;
            case "album_progress": {
              setMeasuringAlbum(true);
              const name = update.album ? ` — ${update.album}` : "";
              setProgressLabel(`Measuring album loudness ${update.position}/${update.total}${name}`);
              setProgressPercent(null);
              break;
            }
            case "finalizing":
              setMeasuringAlbum(false);
              setProgressLabel("Preparing results…");
              setProgressPercent(null);
              break;
          }
        });
      });
      acceptsUpdates = false;
      const { added, refreshed, report: merged } = publish(result);
      const completed = result.report.files.length;
      const count = `${completed} ${completed === 1 ? "file" : "files"}`;
      if (result.cancelled) {
        props.onToast(
          measuringAlbum()
            ? "Album loudness skipped. Analyzed tracks are still in the list."
            : completed
              ? `Analysis cancelled — kept ${count} from this scan.`
              : "Analysis cancelled.",
        );
      } else if (refreshed.length) {
        props.onToast(
          `Updated ${refreshed.length} · Added ${added} — ${merged.files.length} in the list.`,
        );
      } else {
        props.onToast(
          completed
            ? `Added ${count} — ${merged.files.length} in the list.`
            : `All ${result.skipped} files are already in the list.`,
        );
      }
    } catch (e) {
      showImportError(e);
    } finally {
      acceptsUpdates = false;
      await finishTask();
    }
  };
  const loadReport = async (path: string) => {
    if (busy()) return;
    setImportError(null);
    startTask("report", "Loading report…");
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
  const generateSpectrograms = async (
    size: SpectrogramSize = "half",
    color: SpectrogramColor = "green",
  ) => {
    const paths = orderedFiles().map((file) => file.path);
    if (busy() || paths.length === 0) return;
    setSpectrogramReport(null);
    startTask(
      "spectrogram",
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
      await finishTask();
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
    const remap = new Map([[oldPath, newPath]]);
    const files = current.files.map((file) => {
      const album_loudness = repointAlbumEvidencePaths(file.album_loudness, remap);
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
    get canCancel() {
      return canCancel();
    },
    get cancelling() {
      return cancelling();
    },
    get keepResultsWhileBusy() {
      return keepResultsWhileBusy();
    },
    get previewingResults() {
      return previewingResults();
    },
    get importError() {
      return importError();
    },
    get measuringAlbum() {
      return measuringAlbum();
    },
    get progressLabel() {
      return cancelling() ? "Cancelling…" : progressLabel();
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
