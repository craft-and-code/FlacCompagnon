import { createEffect, createMemo, createSignal, on } from "solid-js";
// Application root: owns the state several features share, and wires the
// pieces together. Anything with real logic of its own lives in a hook or a
// component under src/components — this file should stay readable as a
// description of the app's shape.
import { albumLoudnessByPath } from "../albumEvidence";
import { fileSearchFields, matchesSearch } from "../format";
import type { LossyFilter } from "../types";
import { nextSort, sortFiles, type SortColumn, type SortState } from "./tableSort";
import { useAnalysis } from "./useAnalysis";
import { useMissingFiles } from "./useMissingFiles";
import { useSelection } from "./useSelection";
import { useTagCache, useTagPrefetch } from "./useTagCache";
import { useToast } from "./useToast";
/** Own the complete list, its display projection and its path-qualified caches. */
export function createWorkspace(toastState: ReturnType<typeof useToast>) {
  const [searchQuery, setSearchQuery] = createSignal("");
  const [lossyFilter, setLossyFilter] = createSignal<LossyFilter>("all");
  const cache = useTagCache();
  // Selection and caches follow the file list: a row that no longer exists
  // can't stay selected, and a cleared list drops its cached tags entirely.
  const [presentPaths, setPresentPaths] = createSignal<Set<string>>(new Set());
  const onFilesChanged = (present: Set<string>) => {
    setPresentPaths(present);
    if (present.size === 0) {
      cache.clear();
      setLossyFilter("all");
    }
  };
  const analysis = useAnalysis({
    get onToast() {
      return toastState.showToast;
    },
    onFilesChanged,
    onFilesRefreshed: cache.invalidate,
  });
  const orderedPaths = createMemo(() => analysis.orderedFiles.map((f) => f.path));
  const albumLevels = createMemo(() => albumLoudnessByPath(analysis.report?.files ?? []));
  createEffect(
    on(
      () => [orderedPaths(), cache.retain],
      () => {
        cache.retain(new Set(orderedPaths()));
      },
    ),
  );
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
  // Search box in the top bar: a pure display filter over the table. The
  // selection, drag-reorder and every export read from
  // `analysis.orderedFiles`/`orderedPaths` directly and never learn this
  // filter exists, so hiding a row here can't drop it from a CSV/JSON/M3U
  // export. Playback is the one exception — see `displayedPaths` below.
  //
  // Matches against the row data and the embedded tags already held by the
  // shared cache, not just the file name — so "24-bit", "transcoded", an
  // artist, album or catalogue number all filter the list. A multiword query
  // must occur together within one value; words from unrelated tags must not
  // combine into a false match.
  const hasSearchQuery = createMemo(() => searchQuery().trim().length > 0);
  const visiblePaths = createMemo(() => {
    const filter = lossyFilter();
    const query = searchQuery();
    const searching = hasSearchQuery();
    if (!searching && filter === "all") return null;
    const term = query.trim().toLowerCase();
    const lossyQuery = term === "lossy";
    const hintQuery = term === "bandwidth hint" || term === "bandwidth hints";
    const lossyOnly = filter === "lossy" || lossyQuery;
    const hintOnly = filter === "bandwidth" || hintQuery;
    const matches = new Set<string>();
    for (const f of analysis.orderedFiles) {
      if (lossyOnly && (f.error || !f.detections.lossy)) continue;
      if (hintOnly && (f.error || !f.lossy_bandwidth_hint)) continue;
      if (
        !searching ||
        lossyQuery ||
        hintQuery ||
        matchesSearch(
          fileSearchFields(f, cache.tags.get(f.path), albumLevels().get(f.path)?.lufs),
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
  // What the table is actually showing right now — filtered by the search
  // box, then sorted if a column sort is active. Unlike `visiblePaths`
  // above, this *does* drive playback: the footer's Play button starting
  // "the wrong track" (the first one in import order, not the first one on
  // screen) is confusing in a way dropping a hidden row from a CSV export
  // never would be, so Play/Previous/Next (usePlaybackQueue) and the natural
  // end-of-track auto-advance (usePlayback) both walk this list instead of
  // the raw `orderedPaths`. Exports and drag-reorder are unaffected — they
  // never read this.
  const displayedFiles = createMemo(() => {
    const paths = visiblePaths();
    const ordering = sort();
    const filtered =
      paths == null
        ? analysis.orderedFiles
        : analysis.orderedFiles.filter((f) => paths.has(f.path));
    return ordering ? sortFiles(filtered, ordering, albumLevels()) : filtered;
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
  useTagPrefetch(
    () => orderedPaths(),
    () => cache.fetchMissing,
  );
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
    cache,
    analysis,
    orderedPaths,
    presence,
    visiblePaths,
    sort,
    onSortChange,
    displayedFiles,
    albumLevels,
    displayedPaths,
    selection,
    hasResults,
    selectedTagSets,
    selectedFormats,
    visibleSelectedPaths,
  };
}
