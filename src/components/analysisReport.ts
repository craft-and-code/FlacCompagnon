import { albumEvidencePaths } from "../albumEvidence";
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
  // A relocated member may be measured in another folder from the row that
  // holds its old proof. The proof's member paths survive such moves.
  const previousFiles = (previous?.files ?? []).map((file) =>
    albumEvidencePaths(file.album_loudness)?.some((path) => scanned.has(path))
      ? { ...file, album_loudness: null }
      : file,
  );
  const filesByPath = new Map(
    applyAlbumUpdates(previousFiles, albumUpdates).map((file) => [file.path, file]),
  );
  const refreshed: string[] = [];
  for (const file of fresh.files) {
    if (filesByPath.has(file.path)) refreshed.push(file.path);
    filesByPath.set(file.path, file);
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
