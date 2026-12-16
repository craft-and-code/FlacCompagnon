import type { AnalysisPreview, FolderReport } from "../types";

/** Merge a batch snapshot over the listing that was sent to the analysis worker. */
export function mergeAnalysisReport(previous: FolderReport | null, update: AnalysisPreview) {
  const { report: fresh, album_updates: albumUpdates } = update;
  if (previous && fresh.files.length === 0 && Object.keys(albumUpdates).length === 0) {
    return { report: previous, refreshed: [], added: 0 };
  }
  const filesByPath = new Map(
    (previous?.files ?? []).map((file) => [
      file.path,
      Object.prototype.hasOwnProperty.call(albumUpdates, file.path)
        ? { ...file, album_loudness: albumUpdates[file.path] }
        : file,
    ]),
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
