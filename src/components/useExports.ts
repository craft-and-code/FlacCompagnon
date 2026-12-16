import { createMemo, createSignal } from "solid-js";
// Writes reports and playlists to the chosen destination or the opened report.
//
// Report saving is two backend commands rather than one that always writes
// both, so the menu's standalone "Export CSV"/"Export JSON" can produce a
// single file — the toolbar's "Save…" just calls both in sequence instead of
// the backend carrying a third do-both command that would duplicate them.
import { save } from "@tauri-apps/plugin-dialog";
import * as api from "../api";
import { commonDir, pathSeparator, playlistNameFrom, reportNameFrom } from "../format";
import type { FileAnalysis, FolderReport, PlaylistEntry, PlaylistFormat, TagSet } from "../types";
export interface UseExportsArgs {
  report: FolderReport | null;
  reportPath: string | null;
  /// The table's sort order, including rows hidden by a filter.
  orderedFiles: FileAnalysis[];
  targets: string[];
  busy: boolean;
  playlistTags: (paths: string[]) => Promise<Map<string, TagSet | null>>;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function useExports(props: UseExportsArgs) {
  const [exporting, setExporting] = createSignal(false);
  // Toolbar and native menu actions can target the same report. Hold the
  // write through both formats of Save so their snapshots cannot interleave.
  const withExport = <Args extends unknown[]>(write: (...args: Args) => Promise<void>) =>
    async (...args: Args) => {
      if (props.busy || exporting()) return;
      setExporting(true);
      try {
        await write(...args);
      } finally {
        setExporting(false);
      }
    };
  /// Snapshot the entire list in export order. `null` means there is no report to save.
  const reportToSave = (): FolderReport | null => {
    if (!props.report) return null;
    return { ...props.report, files: [...props.orderedFiles] };
  };
  const defaultPath = (name: string): string => {
    const dir = props.report ? commonDir(props.report.files.map((f) => f.path)) : "";
    if (!dir) return name;
    const sep = pathSeparator(dir);
    return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
  };
  const nameSource = createMemo(() =>
    props.targets.length === 1 ? props.targets[0] : (props.report?.root ?? ""),
  );
  const chooseDestination = async (options: Parameters<typeof save>[0]) => {
    try {
      return await save(options);
    } catch (error) {
      props.onToast(`Unable to open the save dialog. ${String(error)}`, "error");
      return null;
    }
  };
  /// One dialog, both formats — the extension of what you pick only decides
  /// the stem, since each command forces its own.
  const saveReport = async () => {
    const payload = reportToSave();
    if (!payload) return;
    const dest = await chooseDestination({
      defaultPath: defaultPath(reportNameFrom(nameSource(), "csv")),
      filters: [{ name: "Report (CSV + JSON)", extensions: ["csv", "json"] }],
    });
    if (typeof dest !== "string") return;
    let csvSaved = false;
    try {
      await api.saveReportCsv(dest, payload);
      csvSaved = true;
      await api.saveReportJson(dest, payload);
      props.onToast("Saved (CSV + JSON).");
    } catch (error) {
      props.onToast(csvSaved ? `CSV saved. ${String(error)}` : String(error), "error");
    }
  };
  const exportReport = async (format: "csv" | "json") => {
    const payload = reportToSave();
    if (!payload) return;
    const dest = await chooseDestination({
      defaultPath: defaultPath(reportNameFrom(nameSource(), format)),
      filters: [{ name: `${format.toUpperCase()} report`, extensions: [format] }],
    });
    if (typeof dest !== "string") return;
    try {
      if (format === "csv") await api.saveReportCsv(dest, payload);
      else await api.saveReportJson(dest, payload);
      props.onToast(`Saved (${format.toUpperCase()}).`);
    } catch (e) {
      props.onToast(String(e), "error");
    }
  };
  const exportPlaylist = async (format: PlaylistFormat) => {
    if (!props.report) return;
    const files = [...props.orderedFiles];
    // Capture order and start the tag snapshot before the save dialog yields.
    const pendingTags =
      format === "Extended" ? props.playlistTags(files.map((file) => file.path)) : null;
    const ext = format === "Extended" ? "m3u8" : "m3u";
    const dest = await chooseDestination({
      defaultPath: defaultPath(playlistNameFrom(nameSource(), ext)),
      filters: [
        {
          name: format === "Extended" ? "Extended M3U" : "Simple M3U",
          extensions: [ext],
        },
      ],
    });
    if (typeof dest !== "string") return;
    try {
      const tags = await pendingTags;
      const entries: PlaylistEntry[] = files.map((file) => {
        const metadata = tags?.get(file.path);
        return {
          path: file.path,
          duration_secs: file.duration_secs,
          title: metadata?.title ?? null,
          artist: metadata?.artist ?? null,
        };
      });
      await api.savePlaylist(dest, entries, format);
      props.onToast(`Playlist saved (${entries.length} track${entries.length === 1 ? "" : "s"}).`);
    } catch (e) {
      props.onToast(String(e), "error");
    }
  };
  const updateLoadedReport = async () => {
    const dest = props.reportPath;
    const payload = reportToSave();
    if (!dest || !payload) return;
    try {
      await api.saveReportJson(dest, payload);
      props.onToast("Report updated.");
    } catch (error) {
      props.onToast(String(error), "error");
    }
  };
  return {
    exporting,
    saveReport: withExport(saveReport),
    exportReport: withExport(exportReport),
    exportPlaylist: withExport(exportPlaylist),
    updateLoadedReport: withExport(updateLoadedReport),
  };
}
