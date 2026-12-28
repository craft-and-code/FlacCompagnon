import { createSignal, type Accessor } from "solid-js";
// Generate PDF: one document with a page per selected track, in table order.
import { save } from "@tauri-apps/plugin-dialog";
import * as api from "../api";
import { besideFiles, reportNameFrom } from "../format";
import { english, reportWarnings } from "../inspection/coverage";
import type { WithPreview } from "../inspection/previewStream";
import type { FileAnalysis } from "../types";

interface Options {
  withPreview: WithPreview;
  busy: Accessor<boolean>;
  start: () => void;
  finish: () => Promise<void>;
  onToast: (message: string, kind?: "info" | "error") => void;
}

const count = (tracks: number) => `${tracks} ${tracks === 1 ? "track" : "tracks"}`;

export function usePdfReport(options: Options) {
  const [choosing, setChoosing] = createSignal(false);

  const chooseDestination = async (files: FileAnalysis[]) => {
    const paths = files.map((file) => file.path);
    const source = files.length === 1 ? paths[0] : besideFiles(paths, "");
    setChoosing(true);
    try {
      return await save({
        defaultPath: besideFiles(paths, reportNameFrom(source, "pdf")),
        filters: [{ name: "PDF report", extensions: ["pdf"] }],
      });
    } catch (error) {
      options.onToast(`Unable to open the save dialog. ${String(error)}`, "error");
      return null;
    } finally {
      setChoosing(false);
    }
  };

  return async (selected: FileAnalysis[]) => {
    if (options.busy() || choosing() || selected.length === 0) return;
    // Snapshot the selection and its order before the dialog yields.
    const tracks = selected.map((file) => ({ file, warnings: reportWarnings(file, english) }));
    const dest = await chooseDestination(selected);
    if (typeof dest !== "string" || options.busy()) return;
    const created = new Date().toLocaleDateString("en-GB", { dateStyle: "long" });
    options.start();
    try {
      const result = await options.withPreview((channel) =>
        api.savePdfReport(dest, tracks, created, channel),
      );
      const missing = result.without_charts.length;
      options.onToast(
        result.cancelled
          ? "PDF report cancelled. Nothing was written."
          : `PDF saved (${count(result.tracks)}${missing ? `, ${missing} without charts` : ""}).`,
      );
    } catch (error) {
      options.onToast(String(error), "error");
    } finally {
      await options.finish();
    }
  };
}
