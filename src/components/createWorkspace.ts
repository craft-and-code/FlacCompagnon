import { batch, createEffect, createMemo, createSignal, on } from "solid-js";
// Application root: owns the state several features share, and wires the
// pieces together. Anything with real logic of its own lives in a hook or a
// component under src/components — this file should stay readable as a
// description of the app's shape.
import { albumLoudnessByPath } from "../albumEvidence";
import { tagTableColumns, type TagTableColumn } from "./tagTableColumns";
import { byAlbumSort } from "./tableSort";
import { useResultView } from "./useResultView";
import { useAnalysis } from "./useAnalysis";
import { useDockStatus } from "./dockStatus";
import { useMissingFiles } from "./useMissingFiles";
import { useSelection } from "./useSelection";
import { useTagCache } from "./useTagCache";
import { useToast } from "./useToast";
/** Own the complete list, its display projection and its path-qualified caches. */
export function createWorkspace(toastState: ReturnType<typeof useToast>) {
  const [renderedPaths, setRenderedPaths] = createSignal<string[]>([]);
  const cache = useTagCache();
  // Selection and caches follow the file list: a row that no longer exists
  // can't stay selected, and a cleared list drops its cached tags entirely.
  const [presentPaths, setPresentPaths] = createSignal<Set<string>>(new Set());
  const onFilesChanged = (present: Set<string>) => {
    setPresentPaths(present);
    if (present.size === 0) {
      cache.clear();
      clearResultFilters();
      setSort(byAlbumSort);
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
  const {
    searchQuery, setSearchQuery, sort, setSort, resultFilters, clearResultFilters, resultFilter,
    visiblePaths, filesInTableOrder, displayedFiles, manualOrder, onSortChange, pathsForFilter,
  } = useResultView(() => analysis.orderedFiles, {
    reportFiles: () => analysis.report?.files ?? [],
    missing: () => presence.missing,
    tagsOnly: analysis.tagsOnly,
    tags: () => cache.searchTags,
    albumLevels,
  });
  const dock = useDockStatus({
    busy: () => analysis.busy,
    percent: () => analysis.progressPercent,
    review: () => pathsForFilter("To review")?.size ?? 0,
  });
  // Keep the order explicitly saved in reopened reports.
  createEffect(on(() => analysis.reportLoadVersion, () => setSort(null), { defer: true }));
  function reorderFiles(paths: string[]) {
    batch(() => {
      analysis.setDisplayOrder(paths);
      manualOrder();
    });
  }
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
  // Keep the column available after its last value is cleared, so the
  // user can still add a value in another row during this session.
  const extendedKeys = createMemo((known: ReadonlySet<string>) => {
    if (!analysis.tagsOnly()) return new Set<string>();
    const next = new Set(known);
    for (const tags of cache.searchTags.values()) {
      if (tags) for (const [key] of tags.extra) next.add(key);
    }
    return next.size === known.size ? known : next;
  }, new Set<string>());
  const tagColumns = createMemo((previous: TagTableColumn[]) => tagTableColumns(extendedKeys(), previous), []);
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
    resultFilter,
    resultFilters,
    clearResultFilters,
    cache,
    tagColumns,
    setRenderedPaths,
    analysis,
    orderedPaths,
    presence,
    visiblePaths,
    sort,
    onSortChange,
    manualOrder,
    reorderFiles,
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
