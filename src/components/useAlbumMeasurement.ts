import type { Accessor, Setter } from "solid-js";
import { measureAlbumLoudness } from "../api";
import type { AlbumBatch, FolderReport } from "../types";
import { applyAlbumUpdates } from "./analysisReport";

interface Options {
  busy: Accessor<boolean>;
  report: Accessor<FolderReport | null>;
  setReport: Setter<FolderReport | null>;
  start: () => void;
  finish: () => Promise<void>;
  onProgressLabel: (label: string) => void;
  onToast: (message: string, kind?: "info" | "error") => void;
}

function announceResult(result: AlbumBatch, onToast: Options["onToast"]) {
  const count = `${result.measured} ${result.measured === 1 ? "album" : "albums"}`;
  const summary = result.cancelled ? "Album loudness cancelled." : "Album loudness finished.";
  const available = result.measured ? ` Available for ${count}. Save the report to keep it.` : "";
  if (result.errors.length) {
    onToast(`${summary}${available} ${result.errors.length} failed. ${result.errors[0]}`, "error");
  } else if (result.cancelled || result.measured) {
    onToast(`${summary}${available}`);
  } else {
    onToast("No listed albums to measure.", "error");
  }
}

/** Measure against a stable listing and attach completed proofs to the current report. */
export function useAlbumMeasurement(options: Options) {
  return async (selected: string[]) => {
    if (options.busy()) return;
    const current = options.report();
    if (!current?.files.length) {
      options.onToast("Add tracks before measuring album loudness.");
      return;
    }
    options.start();
    let acceptsProgress = true;
    try {
      const result = await measureAlbumLoudness(
        current.files,
        selected,
        ({ position, total, album }) => {
          if (!acceptsProgress) return;
          const name = album ? ` — ${album}` : "";
          options.onProgressLabel(`Measuring album loudness ${position}/${total}${name}`);
        },
      );
      acceptsProgress = false;
      if (options.report() !== current) {
        options.onToast("The list changed. Measure album loudness again.", "error");
        return;
      }
      if (Object.keys(result.album_updates).length > 0) {
        options.setReport({
          ...current,
          files: applyAlbumUpdates(current.files, result.album_updates),
        });
      }
      announceResult(result, options.onToast);
    } catch (error) {
      options.onToast(String(error), "error");
    } finally {
      acceptsProgress = false;
      await options.finish();
    }
  };
}
