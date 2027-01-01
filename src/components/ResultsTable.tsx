import type { Finding } from "../inspection/evidence";
import type { AlbumLoudness } from "../albumEvidence";
import type { MutableRef } from "../handles";
import type { CoverArt, FileAnalysis, TagSet } from "../types";
import { RowMenu } from "./RowMenu";
import { useResultsRowMenu } from "./useResultsRowMenu";
import type { ResultFilterControls } from "./resultFilters";
import type { TagTableColumn } from "./tagTableColumns";
import type { SortColumn, SortState } from "./tableSort";
import type { NowPlaying } from "./usePlayback";
import { useRowDrag } from "./useRowDrag";
import type { TableScrollHandle } from "./useTableWindow";
import type { useTagTable } from "./useTagTable";
import { createMemo } from "solid-js";
import { ResultsGrid } from "./ResultsGrid";
import type { GridRowProps } from "./TableRows";
import { RENAME_CLICK_GAP_MS } from "./useTrackInspection";
import { ResultRow } from "./ResultRow";

export interface ResultsTableProps {
  /// Complete list in table order, including tracks hidden by the filter.
  files: FileAnalysis[];
  covers: Map<string, CoverArt | null>;
  /// Backs the optional tag-derived columns (Artist, Album, ...) — the same
  /// cache the tag panel and thumbnail column already share.
  tags: Pick<ReadonlyMap<string, TagSet | null>, "get">;
  nowPlaying: NowPlaying | null;
  selectedPaths: string[];
  /// The parent's filtered/sorted list, shared with the playback queue.
  displayedFiles: FileAnalysis[];
  albumLevels?: ReadonlyMap<string, AlbumLoudness>;
  filterKey: string;
  filterControls?: ResultFilterControls;
  scrollRef?: MutableRef<TableScrollHandle | null>;
  onRenderedPaths?: (paths: string[]) => void;
  indexingTags?: boolean;
  tagEditor?: ReturnType<typeof useTagTable>;
  tagColumns?: readonly TagTableColumn[];
  dragOver?: boolean;
  /// `null` means the natural/manual (drag-reordered) order — lifted up to
  /// App.tsx (not owned here) because Play/Previous/Next and the natural
  /// end-of-track auto-advance need to walk the exact same order this table
  /// is showing, not a copy only this component knows about. See
  /// tableSort.ts's doc comment.
  sort: SortState | null;
  onSortChange: (column: SortColumn) => void;
  onManualOrder?: () => void;
  /// The one row currently showing an editable name field, or `null`.
  editingPath: string | null;
  renameBusy: boolean;
  /// Playback and mutations stay gated while an analysis updates the report.
  trackActionsDisabled: boolean;
  /// Paths that no longer resolve on disk — see useMissingFiles.ts.
  missing: Set<string>;
  onSelectRow: (path: string, ev: MouseEvent) => void;
  /// Opens the rename field for `path` — only ever called for the sole
  /// selected row, well after the click that selected it (see
  /// `RENAME_CLICK_GAP_MS`).
  onInspect?: (path: string, finding?: Finding) => void;
  onCompareSelectedFiles?: () => void;
  onGeneratePdf?: (paths: readonly string[]) => void;
  onStartRename: (path: string) => void;
  onCancelRename: () => void;
  onSubmitRename: (path: string, newStem: string) => void;
  onReorder: (order: string[]) => void;
  /// Rows dragged out of the window, missing files already left out.
  onDragOut?: (paths: string[]) => void;
  onReveal: (path: string) => void;
  onTogglePlay: (path: string) => void;
  onDelete: (path: string, isSelected: boolean) => void;
  /// Several files at once, in display order: the row menu and its shortcuts.
  onRevealPaths: (paths: string[]) => void;
  onCopyPaths: (paths: string[]) => void;
}
export function ResultsTable(props: ResultsTableProps) {
  const tableRef = { current: null } as {
    current: HTMLTableElement | null;
  };
  const orderedPaths = createMemo(() => props.files.map((f) => f.path));
  const canReorder = () => !props.sort || props.sort.byAlbum;
  const rowDragState = useRowDrag({
    tableRef,
    get orderedPaths() {
      return orderedPaths();
    },
    get selectedPaths() {
      return props.selectedPaths;
    },
    get onReorder() {
      return canReorder() ? props.onReorder : undefined;
    },
    get onDragOut() {
      const out = props.onDragOut;
      if (!out) return undefined;
      return (paths: string[]) => {
        const present = paths.filter((path) => !props.missing.has(path));
        if (present.length > 0) out(present);
      };
    },
  });
  const rowMenu = useResultsRowMenu(props);
  const row = desktopRow(props, rowDragState, rowMenu.open);
  return (
    <ResultsGrid
      {...props}
      tableRef={tableRef}
      dragDisabled={!canReorder() && !props.onDragOut}
      row={row}
    >
      <RowMenu
        at={rowMenu.anchor()}
        title={rowMenu.title()}
        items={rowMenu.items()}
        onClose={rowMenu.close}
      />
    </ResultsGrid>
  );
}

function desktopRow(
  props: ResultsTableProps,
  drag: ReturnType<typeof useRowDrag>,
  onRowContextMenu: (path: string, event: MouseEvent) => void,
) {
  const selected = createMemo(() => new Set(props.selectedPaths));
  const dragging = createMemo(() => new Set(drag.dragState.active ? drag.dragState.paths : []));
  let lastRowClick: { path: string; time: number } | null = null;

  return (row: GridRowProps<FileAnalysis>) => {
    const path = row.file.path;
    const canRename = () =>
      selected().has(path) &&
      props.selectedPaths.length === 1 &&
      !props.trackActionsDisabled &&
      !props.editingPath &&
      !props.missing.has(path);
    return (
      <ResultRow
        file={row.file}
        rowIndex={row.rowIndex}
        cover={props.covers.get(path)}
        tag={props.tags.get(path)}
        tagEditor={props.tagEditor}
        tagColumns={row.tagColumns}
        columns={row.columns}
        filterControls={props.filterControls}
        playing={props.nowPlaying?.path === path}
        dop={props.nowPlaying?.path === path && props.nowPlaying.transport?.mode === "dop"}
        playingRequestId={
          props.nowPlaying?.path === path && props.nowPlaying.transport
            ? props.nowPlaying.requestId
            : null
        }
        selected={selected().has(path)}
        dragging={dragging().has(path)}
        dropEdge={
          drag.dragState.dropTarget?.path === path
            ? drag.dragState.dropTarget.before
              ? "before"
              : "after"
            : null
        }
        editing={props.editingPath === path}
        canRename={canRename()}
        renameBusy={props.renameBusy}
        trackActionsDisabled={props.trackActionsDisabled}
        missing={props.missing.has(path)}
        onReveal={() => props.onReveal(path)}
        onTogglePlay={() => props.onTogglePlay(path)}
        onDelete={() => props.onDelete(path, selected().has(path))}
        onCancelRename={props.onCancelRename}
        onSubmitRename={(name) => props.onSubmitRename(path, name)}
        onMouseDown={(event) => {
          if (!props.trackActionsDisabled) drag.onRowMouseDown(path, event);
        }}
        onInspect={(finding) => {
          lastRowClick = null;
          if (!props.trackActionsDisabled && !props.editingPath) props.onInspect?.(path, finding);
        }}
        onContextMenu={(event) => onRowContextMenu(path, event)}
        onRowClick={(event) => {
          if (drag.consumeClickSuppression()) return;
          const cell = (event.target as HTMLElement).closest("td");
          const clickedName = cell?.classList.contains("fname");
          const tag = props.tagEditor
            ? props.tagColumns?.find((column) => column.field === cell?.dataset.tagField)
            : undefined;
          const field = clickedName ? "file" : (tag?.field ?? null);
          const plainClick =
            event.detail < 2 &&
            !event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey;
          const spaced =
            lastRowClick?.path !== path ||
            event.timeStamp - lastRowClick.time > RENAME_CLICK_GAP_MS;
          lastRowClick =
            plainClick && !props.trackActionsDisabled ? { path, time: event.timeStamp } : null;
          if (field && plainClick && spaced && canRename()) {
            if (tag?.field) props.tagEditor?.start(path, tag.field);
            else props.onStartRename(path);
          } else props.onSelectRow(path, event);
        }}
      />
    );
  };
}
