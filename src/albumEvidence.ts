import type { FileAnalysis } from "./types";

export interface AlbumLoudness {
  lufs: number;
  historical: boolean;
}

export function isHistoricalAlbumEvidence(evidence: unknown): boolean {
  return (
    typeof evidence === "object" &&
    evidence !== null &&
    "historical" in evidence &&
    evidence.historical === true
  );
}

/** Read the display paths of a complete measurement, including relocated members. */
export function albumEvidencePaths(value: unknown): string[] | null {
  if (
    typeof value !== "object" ||
    value === null ||
    "error" in value ||
    ("complete" in value && value.complete === false) ||
    !("measurement" in value) ||
    !("files" in value) ||
    !Array.isArray(value.files) ||
    value.files.length === 0
  ) {
    return null;
  }
  const paths =
    "source_paths" in value ? value.source_paths : value.files.map((file) => file?.path);
  return Array.isArray(paths) &&
    paths.length === value.files.length &&
    paths.every((path) => typeof path === "string" && path.length > 0)
    ? paths
    : null;
}

/** Project each saved measurement onto its member rows for display and sorting. */
export function albumLoudnessByPath(
  files: readonly Pick<FileAnalysis, "album_loudness">[],
): Map<string, AlbumLoudness> {
  const values = new Map<string, AlbumLoudness>();
  for (const { album_loudness: evidence } of files) {
    if (typeof evidence !== "object" || evidence === null || !("measurement" in evidence)) continue;
    const { measurement } = evidence;
    if (
      typeof measurement !== "object" ||
      measurement === null ||
      !("integrated_lufs" in measurement)
    ) continue;
    const lufs = measurement.integrated_lufs;
    if (typeof lufs !== "number" || !Number.isFinite(lufs)) continue;
    const paths = albumEvidencePaths(evidence);
    if (!paths) continue;
    const historical = isHistoricalAlbumEvidence(evidence);
    const level = { lufs, historical };
    for (const path of paths) {
      if (!historical || !values.has(path)) values.set(path, level);
    }
  }
  return values;
}

/** Keep the original programme evidence if another measured member is still listed. */
export function removeRowsKeepingAlbumEvidence(files: FileAnalysis[], removedPaths: Set<string>) {
  const remaining = files.filter(({ path }) => !removedPaths.has(path));
  const detached = files.filter((file) => removedPaths.has(file.path) && file.album_loudness != null);
  if (!detached.length || !remaining.length) return remaining;

  const rows = new Map(remaining.map((file) => [file.path, file]));
  for (const { album_loudness: evidence } of detached) {
    for (const path of albumEvidencePaths(evidence) ?? []) {
      const row = rows.get(path);
      if (row && !albumEvidencePaths(row.album_loudness)) {
        rows.set(path, { ...row, album_loudness: evidence });
        break;
      }
    }
  }
  return [...rows.values()];
}

/** Update display paths while retaining the original measured file identities. */
export function repointAlbumEvidencePaths(value: unknown, moves: ReadonlyMap<string, string>): unknown {
  if (typeof value !== "object" || value === null) return value;
  const paths = albumEvidencePaths(value);
  if (!paths?.some((path) => moves.has(path))) return value;
  return { ...value, historical: true, source_paths: paths.map((path) => moves.get(path) ?? path) };
}
