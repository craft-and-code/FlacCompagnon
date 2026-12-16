import { createMemo } from "solid-js";
// Everything that writes a file the user picked a location for: the CSV/JSON
// report and the M3U playlist.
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
  /// The table's display order — what every export follows.
  orderedFiles: FileAnalysis[];
  targets: string[];
  busy: boolean;
  tags: Map<string, TagSet | null>;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function useExports(props: UseExportsArgs) {
  /// The report as it should be written: display order, not the backend's own
  /// path-sorted order. `null` means "nothing to save", a no-op for callers.
  const reportToSave = (): FolderReport | null => {
    if (props.busy || !props.report) return null;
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
  /// Built entirely from data already on hand — duration from the analysis,
  /// title/artist from the tag cache — falling back to the plain file name for
  /// anything untagged, same as any player would.
  const exportPlaylist = async (format: PlaylistFormat) => {
    if (props.busy || !props.report) return;
    // Capture order and metadata before the native destination picker yields to other actions.
    const entries: PlaylistEntry[] = props.orderedFiles.map((file) => {
      const tags = props.tags.get(file.path);
      return {
        path: file.path,
        duration_secs: file.duration_secs,
        title: tags?.title ?? null,
        artist: tags?.artist ?? null,
      };
    });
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
      await api.savePlaylist(dest, entries, format);
      props.onToast(`Playlist saved (${entries.length} track${entries.length === 1 ? "" : "s"}).`);
    } catch (e) {
      props.onToast(String(e), "error");
    }
  };
  return {
    saveReport,
    exportReport,
    exportPlaylist,
  };
}
