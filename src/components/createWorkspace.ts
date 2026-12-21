import { createEffect, createMemo, createSignal, on } from "solid-js";
// Application root: owns the state several features share, and wires the
// pieces together. Anything with real logic of its own lives in a hook or a
// component under src/components — this file should stay readable as a
// description of the app's shape.
import { albumLoudnessByPath } from "../albumEvidence";
import { fileSearchFields, matchesSearch } from "../format";
import { english, missingChecks, trackWarnings } from "../inspection/coverage";
import type { LossyFilter } from "../types";
import { nextSort, sortFiles, type SortColumn, type SortState } from "./tableSort";
import { useAnalysis } from "./useAnalysis";
import { useDockStatus } from "./dockStatus";
import { useMissingFiles } from "./useMissingFiles";
import { useSelection } from "./useSelection";
import { useTagCache } from "./useTagCache";
import { useToast } from "./useToast";
/** Own the complete list, its display projection and its path-qualified caches. */
const resultFilterLabels = {
  review: "To review",
  incomplete: "Checks without results",
  missing: "Missing files",
};
const resultFilterKeys = ["review", "incomplete", "missing"] as const;
type ResultFilter = (typeof resultFilterKeys)[number];
const clearedResultFilters = { review: false, incomplete: false, missing: false };

export function createWorkspace(toastState: ReturnType<typeof useToast>) {
  const [searchQuery, setSearchQuery] = createSignal("");
  const [lossyFilter, setLossyFilter] = createSignal<LossyFilter>("all");
  const [filters, setFilters] = createSignal(clearedResultFilters);
  const clearResultFilters = () => setFilters(clearedResultFilters);
  const [renderedPaths, setRenderedPaths] = createSignal<string[]>([]);
  const cache = useTagCache();
  // Selection and caches follow the file list: a row that no longer exists
  // can't stay selected, and a cleared list drops its cached tags entirely.
  const [presentPaths, setPresentPaths] = createSignal<Set<string>>(new Set());
  const onFilesChanged = (present: Set<string>) => {
    setPresentPaths(present);
    if (present.size === 0) {
      cache.clear();
      setLossyFilter("all");
      clearResultFilters();
    }
  };
  const analysis = useAnalysis({
    get onToast() {
      return toastState.showToast;
    },
    onFilesChanged,
    onFilesRefreshed: cache.invalidate,
    onScanFinished: (outcome, imported) => dock.finished(outcome, imported),
  });
  const orderedPaths = createMemo(() => analysis.orderedFiles.map((f) => f.path));
  const albumLevels = createMemo(() => albumLoudnessByPath(analysis.report?.files ?? []));
  // Whether the listed files are still on disk. Frontend-only and never
  // exported — see useMissingFiles.ts for why it stays out of `FileAnalysis`.
  const presence = useMissingFiles({
    get paths() {
      return orderedPaths();
    },
    get fromReport() {
      return analysis.reportPath != null;
    },
    get reportLoadVersion() {
      return analysis.reportLoadVersion;
    },
    // Reappearing files need fresh metadata rather than the cached failed read.
    onReappeared: cache.invalidate,
    get onToast() {
      return toastState.showToast;
    },
  });
  // Search only filters the table and playback. Exports retain every track
  // in the table's sort order, including tracks hidden by the filter.
  //
  // Matches against the row data and the embedded tags already held by the
  // shared cache, not just the file name — so "24-bit", "transcoded", an
  // artist, album or catalogue number all filter the list. A multiword query
  // must occur together within one value; words from unrelated tags must not
  // combine into a false match.
  const hasSearchQuery = createMemo(() => searchQuery().trim().length > 0);
  const filterPaths = createMemo(() => {
    const paths = { review: new Set<string>(), incomplete: new Set<string>() };
    for (const f of analysis.report?.files ?? []) {
      if (trackWarnings(f, english).length) paths.review.add(f.path);
      if (missingChecks(f, english).length) paths.incomplete.add(f.path);
    }
    return paths;
  });
  const dock = useDockStatus({
    busy: () => analysis.busy,
    percent: () => analysis.progressPercent,
    review: () => filterPaths().review.size,
  });
  const pathsForFilter = (key: ResultFilter) =>
    key === "missing" ? presence.missing : filterPaths()[key];
  const resultFilters = resultFilterKeys.map((key) => ({
    label: resultFilterLabels[key],
    active: () => filters()[key],
    count: () => pathsForFilter(key).size,
    toggle: () => setFilters((state) => ({ ...state, [key]: !state[key] })),
  }));
  const visiblePaths = createMemo(() => {
    const filter = lossyFilter();
    const query = searchQuery();
    const searching = hasSearchQuery();
    const active = resultFilterKeys.filter((key) => filters()[key]).map(pathsForFilter);
    if (!searching && filter === "all" && !active.length) return null;
    const term = query.trim().toLowerCase();
    const lossyQuery = term === "lossy";
    const hintQuery = term === "bandwidth hint" || term === "bandwidth hints";
    const lossyOnly = filter === "lossy" || lossyQuery;
    const hintOnly = filter === "bandwidth" || hintQuery;
    const matches = new Set<string>();
    for (const f of analysis.orderedFiles) {
      if (active.length && !active.some((paths) => paths.has(f.path))) continue;
      if (lossyOnly && (f.error || !f.detections.lossy)) continue;
      if (hintOnly && (f.error || !f.lossy_bandwidth_hint)) continue;
      if (
        !searching ||
        lossyQuery ||
        hintQuery ||
        matchesSearch(
          fileSearchFields(f, cache.searchTags.get(f.path), albumLevels().get(f.path)?.lufs),
          query,
        )
      ) {
        matches.add(f.path);
      }
    }
    return matches;
  });
  // Column sorting (ResultsTable's headers) — state lives here, not in
  // ResultsTable, for the same reason `displayedPaths` below exists: nothing
  // sorted by default (`null` = the natural/drag order the table opens in).
  const [sort, setSort] = createSignal<SortState | null>(null);
  const onSortChange = (column: SortColumn) => {
    setSort((s) => nextSort(s, column));
  };
  const filesInTableOrder = createMemo(() => {
    const files = analysis.orderedFiles;
    const ordering = sort();
    return ordering ? sortFiles(files, ordering, albumLevels()) : files;
  });
  // Playback follows the view. Report and playlist writers use the full sorted list.
  const displayedFiles = createMemo(() => {
    const paths = visiblePaths();
    const files = filesInTableOrder();
    return paths == null ? files : files.filter((file) => paths.has(file.path));
  });
  const displayedPaths = createMemo(() => displayedFiles().map((f) => f.path));
  const selection = useSelection(orderedPaths, displayedPaths);
  createEffect(
    on(
      () => [presentPaths(), selection.pruneSelection],
      () => {
        selection.pruneSelection(presentPaths());
      },
    ),
  );
  createEffect(on(
    () => [orderedPaths(), renderedPaths(), selection.selectedPaths] as const,
    ([listed, rendered, selected]) => cache.prefetch(listed, rendered, selected),
  ));
  const hasResults = createMemo(() => analysis.report != null && analysis.orderedFiles.length > 0);
  // Memoized, not just computed: this array feeds the tag panel's derived
  // state (distinct covers, extended rows), and a fresh identity on every
  // render would keep resetting the cover carousel to the first image.
  const selectedTagSets = createMemo(() => cache.tagSetsFor(selection.selectedPaths));
  // Every distinct format in the selection, for the extended-tags pop-in's
  // format indicator — extended tags (and what its "+" picker can offer)
  // depend on the format, the same reason Mp3tag shows it too.
  const selectedFormats = createMemo(() => {
    const paths = new Set(selection.selectedPaths);
    const formats = new Set(
      analysis.orderedFiles.filter((f) => paths.has(f.path)).map((f) => f.format),
    );
    return [...formats];
  });
  // Renumber in table order and leave any selected rows hidden by a filter alone.
  const selectedPathSet = createMemo(() => new Set(selection.selectedPaths));
  const visibleSelectedPaths = createMemo(() =>
    displayedPaths().filter((path) => selectedPathSet().has(path)),
  );
  return {
    searchQuery,
    setSearchQuery,
    detectionFilter: { value: lossyFilter, set: setLossyFilter },
    resultFilters,
    clearResultFilters,
    cache,
    setRenderedPaths,
    analysis,
    orderedPaths,
    presence,
    visiblePaths,
    sort,
    onSortChange,
    displayedFiles,
    filesInTableOrder,
    albumLevels,
    displayedPaths,
    selection,
    hasResults,
    selectedTagSets,
    selectedFormats,
    visibleSelectedPaths,
  };
}
