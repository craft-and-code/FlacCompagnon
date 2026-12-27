import { albumEvidencePaths, isHistoricalAlbumEvidence } from "../albumEvidence";
import type { AlbumUpdates, AnalysisBatch, FileAnalysis, FolderReport } from "../types";

export function filesInDisplayOrder(report: FolderReport | null, order: string[]) {
  if (!report) return [];
  const byPath = new Map(report.files.map((file) => [file.path, file]));
  return order.map((path) => byPath.get(path)).filter((file): file is FileAnalysis => file != null);
}

export function applyAlbumUpdates(files: FileAnalysis[], updates: AlbumUpdates) {
  return files.map((file) =>
    Object.prototype.hasOwnProperty.call(updates, file.path)
      ? { ...file, album_loudness: updates[file.path] }
      : file,
  );
}

/** Merge a batch snapshot over the listing that was sent to the analysis worker. */
export function mergeAnalysisReport(previous: FolderReport | null, update: AnalysisBatch) {
  const { report: fresh, album_updates: albumUpdates } = update;
  if (previous && fresh.files.length === 0 && Object.keys(albumUpdates).length === 0) {
    return { report: previous, refreshed: [], added: 0 };
  }
  const scanned = new Set(fresh.files.map((file) => file.path));
  const changed = new Set(update.changed_paths);
  // A relocated member may be measured in another folder from the row that
  // holds its old proof. The proof's member paths survive such moves.
  const previousFiles = (previous?.files ?? []).map((file) => {
    const historical = isHistoricalAlbumEvidence(file.album_loudness);
    const retired = albumEvidencePaths(file.album_loudness)?.some(
      (path) => changed.has(path) || (historical && scanned.has(path)),
    );
    return retired ? { ...file, album_loudness: null } : file;
  });
  const filesByPath = new Map(
    applyAlbumUpdates(previousFiles, albumUpdates).map((file) => [file.path, file]),
  );
  const refreshed: string[] = [];
  for (const file of fresh.files) {
    const previousRow = filesByPath.get(file.path);
    if (previousRow) refreshed.push(file.path);
    const albumLoudness = previousRow?.album_loudness;
    filesByPath.set(
      file.path,
      file.album_loudness == null && albumLoudness != null
        ? { ...file, album_loudness: albumLoudness }
        : file,
    );
  }
  const files = [...filesByPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  return {
    report: {
      root: previous?.root ?? fresh.root,
      files,
      has_flac: files.some((file) => file.flac_md5 != null),
    },
    refreshed,
    added: fresh.files.length - refreshed.length,
  };
}
