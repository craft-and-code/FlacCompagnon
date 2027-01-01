import { detectionLabels, DIGITAL_SILENCE } from "../format";
import { english, missingChecks, trackWarnings } from "../inspection/coverage";
import type { Translator } from "../inspection/model";
import type { ListedFile } from "./tableSort";
import type { FileAnalysis } from "../types";

export const resultFilterLabels = [
  "To review",
  "Checks without results",
  "Missing files",
  "Clean",
  "Transcoded",
  "Upsampled",
  "Upscaled",
  "Lossy",
  DIGITAL_SILENCE,
  "Bandwidth hint",
  "Error",
  "MD5 mismatch",
  "No MD5",
] as const;
export type ResultFilter = (typeof resultFilterLabels)[number];

// The app, search field and reports use the same technical status names.
// Only the actions that group several results are translated.
export function filterLabel(filter: ResultFilter, t: Translator) {
  switch (filter) {
    case "To review":
      return t(filter, "À examiner");
    case "Checks without results":
      return t(filter, "Contrôles sans résultat");
    case "Missing files":
      return t(filter, "Fichiers manquants");
    default:
      return filter;
  }
}

export function resultFilterKey(query: string, filters: readonly { active: () => boolean }[]) {
  return JSON.stringify([query, filters.map((filter) => filter.active())]);
}

export interface ResultFilterControls {
  active: (filter: ResultFilter) => boolean;
  select: (filter: ResultFilter) => void;
}

export function fileDetectionLabels(
  file: Partial<Pick<FileAnalysis, "detections" | "error" | "lossy_bandwidth_hint">>,
): (ResultFilter | "—")[] {
  if (file.error) return ["Error"];
  const labels: (ResultFilter | "—")[] = file.detections ? detectionLabels(file.detections) : ["—"];
  if (file.lossy_bandwidth_hint) labels.push("Bandwidth hint");
  return labels;
}

export function resultFilterPaths(files: readonly ListedFile[]) {
  const paths = new Map<ResultFilter, Set<string>>(
    resultFilterLabels.map((label) => [label, new Set<string>()]),
  );
  for (const file of files) {
    if ("unmeasured" in file && !file.error) continue;
    for (const label of fileDetectionLabels(file)) {
      if (label !== "—") paths.get(label)?.add(file.path);
    }
    if (trackWarnings(file, english).length) paths.get("To review")?.add(file.path);
    if (missingChecks(file, english).length) paths.get("Checks without results")?.add(file.path);
    if (file.flac_md5?.state === "Mismatch") paths.get("MD5 mismatch")?.add(file.path);
    if (file.flac_md5?.state === "NoSignature") paths.get("No MD5")?.add(file.path);
  }
  return paths;
}
