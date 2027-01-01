import { createMemo, createSignal, type Accessor } from "solid-js";
import type { AlbumLoudness } from "../albumEvidence";
import type { FileAnalysis, TagSet } from "../types";
import { fileSearchFields, folderName, matchesSearch, tagSearchFields } from "../format";
import { resultFilterLabels, resultFilterPaths, type ResultFilter } from "./resultFilters";
import { isTagSortColumn } from "./tagTableColumns";
import {
  byAlbumSort,
  nextSort,
  sortFiles,
  type ListedFile,
  type SortColumn,
  type SortState,
} from "./tableSort";

/** The browser has paths before it has reports. Keep unfinished rows searchable
 * without ever counting them as completed checks or sorting them as zeroes. */
export function useResultView<T extends ListedFile>(
  ordered: Accessor<T[]>,
  options: {
    reportFiles?: Accessor<FileAnalysis[]>;
    extraFields?: (file: T) => string[];
    missing?: Accessor<Set<string>>;
    tagsOnly?: Accessor<boolean>;
    tags?: Accessor<Pick<ReadonlyMap<string, TagSet | null>, "get">>;
    albumLevels?: Accessor<ReadonlyMap<string, AlbumLoudness>>;
  } = {},
) {
  const [searchQuery, setSearchQuery] = createSignal("");
  const [sort, setSort] = createSignal<SortState | null>(byAlbumSort);
  const [filters, setFilters] = createSignal<ReadonlySet<ResultFilter>>(new Set());
  const clearResultFilters = () => setFilters(new Set<ResultFilter>());
  const resultFilter = {
    active: (label: ResultFilter) => filters().has(label),
    select: (label: ResultFilter) =>
      setFilters((state) => new Set(state.size === 1 && state.has(label) ? [] : [label])),
  };
  // Search only filters the table and playback. Exports retain every track
  // in the table's sort order, including tracks hidden by the filter.
  //
  // Matches against the row data and the embedded tags already held by the
  // shared cache, not just the file name — so "24-bit", "transcoded", an
  // artist, album or catalogue number all filter the list. A multiword query
  // must occur together within one value; words from unrelated tags must not
  // combine into a false match.
  const hasSearchQuery = createMemo(() => searchQuery().trim().length > 0);
  const filterPaths = createMemo(() => resultFilterPaths(options.reportFiles?.() ?? ordered()));
  const pathsForFilter = (label: ResultFilter) =>
    label === "Missing files" ? options.missing?.() : filterPaths().get(label);
  const resultFilters = resultFilterLabels
    .filter((label) => options.missing || label !== "Missing files")
    .map((label) => ({
      label,
      active: () => resultFilter.active(label),
      count: () => pathsForFilter(label)?.size ?? 0,
      toggle: () =>
        setFilters((state) => {
          const next = new Set(state);
          if (next.has(label)) next.delete(label);
          else next.add(label);
          return next;
        }),
    }));
  const visiblePaths = createMemo(() => {
    const query = searchQuery();
    const searching = hasSearchQuery();
    const active = [...filters()].map(pathsForFilter);
    if (!searching && !active.length) return null;
    const term = query.trim().toLowerCase();
    const tagsOnly = options.tagsOnly?.();
    const lossyQuery = !tagsOnly && term === "lossy";
    const hintQuery = !tagsOnly && (term === "bandwidth hint" || term === "bandwidth hints");
    const matches = new Set<string>();
    for (const f of ordered()) {
      if (active.length && !active.some((paths) => paths?.has(f.path))) continue;
      if (lossyQuery && !pathsForFilter("Lossy")?.has(f.path)) continue;
      if (hintQuery && !pathsForFilter("Bandwidth hint")?.has(f.path)) continue;
      if (!searching || lossyQuery || hintQuery) {
        matches.add(f.path);
        continue;
      }
      const tag = options.tags?.().get(f.path);
      const fields =
        "unmeasured" in f
          ? [f.file_name, f.path, f.error ?? ""]
          : tagsOnly
            ? [f.path, f.file_name, folderName(f.path), ...tagSearchFields(tag)]
            : fileSearchFields(f, tag, options.albumLevels?.().get(f.path)?.lufs);
      if (options.extraFields) fields.push(...options.extraFields(f));
      if (matchesSearch(fields, query)) matches.add(f.path);
    }
    return matches;
  });
  const manualOrder = () => setSort(null);
  const onSortChange = (column: SortColumn) => {
    setSort((s) => nextSort(s, column));
  };
  const filesInTableOrder = createMemo(() => {
    const files = ordered();
    const ordering = sort();
    if (!ordering) return files;
    const tags = isTagSortColumn(ordering.column) ? options.tags?.() : undefined;
    return sortFiles(files, ordering, options.albumLevels?.(), tags);
  });
  // Playback follows the view. Report and playlist writers use the full sorted list.
  const displayedFiles = createMemo(() => {
    const paths = visiblePaths();
    const files = filesInTableOrder();
    return paths == null ? files : files.filter((file) => paths.has(file.path));
  });
  return {
    searchQuery,
    setSearchQuery,
    sort,
    setSort,
    resultFilters,
    clearResultFilters,
    resultFilter,
    visiblePaths,
    filesInTableOrder,
    displayedFiles,
    manualOrder,
    onSortChange,
    pathsForFilter,
  };
}
