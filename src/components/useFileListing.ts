import { batch, createMemo, createSignal } from "solid-js";
import { removeRowsKeepingAlbumEvidence, repointAlbumEvidencePaths } from "../albumEvidence";
import { baseName } from "../format";
import type { FolderReport, Relocation } from "../types";
import { filesInDisplayOrder } from "./analysisReport";

/** Keep table order and path identities through edits to either kind of listing. */
export function useFileListing(onFilesChanged: (paths: Set<string>) => void) {
  const [report, setReport] = createSignal<FolderReport | null>(null);
  const [targets, setTargets] = createSignal<string[]>([]);
  const [displayOrder, setDisplayOrder] = createSignal<string[]>([]);
  const orderedFiles = createMemo(() => filesInDisplayOrder(report(), displayOrder()));
  const applyReport = (next: FolderReport, nextTargets: string[], explicitOrder?: string[]) =>
    batch(() => {
      const present = new Set(next.files.map((f) => f.path));
      setReport(next);
      setTargets(nextTargets);
      setDisplayOrder((prev) => {
        if (explicitOrder) return explicitOrder.filter((p) => present.has(p));
        const kept = prev.filter((p) => present.has(p));
        const known = new Set(kept);
        const fresh = next.files
          .map((f) => f.path)
          .filter((p) => !known.has(p))
          .sort((a, b) => a.localeCompare(b));
        return [...kept, ...fresh];
      });
      onFilesChanged(present);
    });
  const clear = () =>
    batch(() => {
      setReport(null);
      setTargets([]);
      setDisplayOrder([]);
      onFilesChanged(new Set());
    });
  /// Relocated measurements are historical until the new files are analyzed.
  const relocateFiles = (moves: Relocation[]) => {
    const current = report();
    if (!current || moves.length === 0) return;
    const remap = new Map(moves.map(({ from, to }) => [from, to]));
    const move = (path: string) => remap.get(path) ?? path;
    const files = current.files.map((file) => {
      const album_loudness = repointAlbumEvidencePaths(file.album_loudness, remap);
      const path = move(file.path);
      if (path !== file.path) {
        return { ...file, path, file_name: baseName(path), album_loudness };
      }
      return album_loudness === file.album_loudness ? file : { ...file, album_loudness };
    });
    applyReport({ ...current, files }, [...new Set(targets().map(move))], displayOrder().map(move));
  };
  /// Remove rows in one update so display order and selection follow the same list.
  const removeFiles = (paths: string[]) => {
    const current = report();
    if (!current || paths.length === 0) return false;
    const files = removeRowsKeepingAlbumEvidence(current.files, new Set(paths));
    if (files.length === 0) return true;
    applyReport({ ...current, files, has_flac: files.some((f) => f.flac_md5 != null) }, targets());
    return false;
  };
  /// Keep the renamed row in place. Apply the report in one batch so the
  /// selection can migrate to the new path without seeing a pruned row first.
  const renameFile = (oldPath: string, newPath: string, newFileName: string) => {
    const current = report();
    if (!current) return;
    const remap = new Map([[oldPath, newPath]]);
    const files = current.files.map((file) => {
      const album_loudness = repointAlbumEvidencePaths(file.album_loudness, remap);
      if (file.path === oldPath) {
        return { ...file, path: newPath, file_name: newFileName, album_loudness };
      }
      return album_loudness === file.album_loudness ? file : { ...file, album_loudness };
    });
    const repoint = (path: string) => remap.get(path) ?? path;
    applyReport(
      { ...current, files },
      [...new Set(targets().map(repoint))],
      displayOrder().map(repoint),
    );
  };
  return {
    report,
    setReport,
    targets,
    orderedFiles,
    setDisplayOrder,
    applyReport,
    clear,
    removeFiles,
    renameFile,
    relocateFiles,
  };
}
