import { onCleanup } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import * as api from "../api";
import { LatestRequest } from "./latestRequest";
import type { useAnalysis } from "./useAnalysis";
import type { useMissingFiles } from "./useMissingFiles";
import type { useSelection } from "./useSelection";
import type { useTagCache } from "./useTagCache";
import type { useToast } from "./useToast";
interface Options {
  analysis: ReturnType<typeof useAnalysis>;
  busy: () => boolean;
  presence: ReturnType<typeof useMissingFiles>;
  cache: ReturnType<typeof useTagCache>;
  selection: ReturnType<typeof useSelection>;
  toastState: ReturnType<typeof useToast>;
  guardTagDraft: (run: () => void, discards?: boolean) => void;
  guardTagRows: (run: () => void, paths?: readonly string[]) => void;
}
/** ReportActions retains the existing native interaction contract. */
export function createReportActions({
  analysis,
  busy,
  presence,
  cache,
  selection,
  toastState,
  guardTagDraft,
  guardTagRows,
}: Options) {
  let active = true;
  let relocation = 0;
  let picking = false;
  const reportPicker = new LatestRequest();
  onCleanup(() => {
    active = false;
    reportPicker.cancel();
  });
  /// Point the listing at a folder the files moved to.
  ///
  /// Only the *missing* rows are repointed, and only those whose file name
  /// turns up under the chosen folder — so a listing assembled from several
  /// places (a mixtape, a comparison set) can be fixed one folder at a time
  /// instead of all-or-nothing.
  const relocateMissing = async () => {
    const missing = [...presence.missing];
    let report = analysis.report;
    const reportPath = analysis.reportPath;
    if (busy() || missing.length === 0 || !report) return;
    const request = ++relocation;
    const current = () =>
      active &&
      !busy() &&
      request === relocation &&
      analysis.report === report &&
      analysis.reportPath === reportPath;
    try {
      const root = await open({
        directory: true,
        multiple: false,
        title: "Where did these files move to?",
      });
      if (!current() || typeof root !== "string") return;
      const candidates = await api.relocatePaths(missing, root);
      if (!current()) return;
      const listed = new Set(report.files.map((file) => file.path));
      const availableMoves = () =>
        candidates.filter((move) => presence.missing.has(move.from) && !listed.has(move.to));
      const showNoMatches = () =>
        toastState.showToast("No unambiguous matches under that folder.", "error");
      if (availableMoves().length === 0) {
        showNoMatches();
        return;
      }
      guardTagDraft(() => guardTagRows(() => {
        if (!current()) return;
        const moves = availableMoves();
        if (moves.length === 0) {
          showNoMatches();
          return;
        }
        const rest = presence.missing.size - moves.length;
        analysis.relocateFiles(moves);
        report = analysis.report;
        // File paths key both the selection and the metadata caches.
        selection.clearSelection();
        cache.invalidate(moves.map((move) => move.to));
        void presence.refresh();
        toastState.showToast(
          rest === 0
            ? `Relocated all ${moves.length} file${moves.length === 1 ? "" : "s"}.`
            : `Relocated ${moves.length} of ${missing.length} — ${rest} still missing.`,
        );
      }, availableMoves().map((move) => move.from)));
    } catch (e) {
      if (current()) toastState.showToast(String(e), "error");
    }
  };
  const loadReport = (path: string) =>
    guardTagDraft(() => guardTagRows(() => {
      if (!busy()) void analysis.loadReport(path);
    }));

  const pick = async (kind: "analysis" | "folder" | "report" | "audio" | "audio-folder") => {
    const canOpenAudio = () => !analysis.orderedFiles.length || analysis.tagsOnly();
    const forTags = kind === "audio" || kind === "audio-folder";
    if (busy() || picking) return;
    if (forTags && !canOpenAudio()) {
      toastState.showToast("Clear the analysis results before opening a list for tag editing.");
      return;
    }
    const report = analysis.report;
    const directory = kind === "folder" || kind === "audio-folder";
    picking = true;
    const result = await reportPicker.run<string | string[] | null>(() => kind === "audio" || kind === "analysis"
      ? api.pickAudioTargets(kind === "analysis")
      : open({
          directory,
          multiple: kind === "folder",
          title: kind === "folder" ? "Choose folders to analyze"
            : kind === "audio-folder" ? "Open audio folder without analysis" : undefined,
          filters: kind === "report" ? [{ name: "Analysis report", extensions: ["json"] }] : undefined,
        }),
    );
    picking = false;
    if (!result.isCurrent() || busy() || analysis.report !== report) return;
    if (result.status === "error") {
      toastState.showToast(`Unable to open the ${kind} picker. ${String(result.error)}`, "error");
    } else if (result.status === "success" && result.value != null) {
      const paths = Array.isArray(result.value) ? result.value : [result.value];
      if (!paths.length) return;
      if (forTags) {
        await analysis.openFiles(paths);
      } else if (kind === "report") loadReport(paths[0]);
      else await analysis.analyze(paths);
    }
  };
  return {
    relocateMissing,
    loadReport,
    pickAnalysisTargets: () => pick("analysis"),
    pickAudioTargets: () => pick("audio"),
    pickAudioFolder: () => pick("audio-folder"),
    pickFolder: () => pick("folder"),
    pickReport: () => pick("report"),
  };
}
