import { ChevronDown, ChevronUp } from "lucide-solid";
import { createMemo, createSignal, Show } from "solid-js";
import type { AlbumLoudness } from "../albumEvidence";
import type { MutableRef } from "../handles";
import type { CoverArt, FileAnalysis, TagSet } from "../types";
import { ColumnMenu } from "./ColumnMenu";
import { dropZone } from "./dropZones";
import "./ResultsTable.css";
import { ResultsPagination } from "./ResultsPagination";
import type { ColumnDef } from "./resultColumns";
import { TableRows } from "./TableRows";
import type { SortColumn, SortState } from "./tableSort";
import { useColumnDrag } from "./useColumnDrag";
import { useColumnPrefs } from "./useColumnPrefs";
import { usePaginatedTableWindow } from "./usePaginatedTableWindow";
import type { NowPlaying } from "./usePlayback";
import { useRowDrag } from "./useRowDrag";
import { useTableColumnWidths } from "./useTableColumnWidths";
import type { TableScrollHandle } from "./useTableWindow";
// Columns that precede the reorderable ones and never move: the drag handle,
// reveal, thumbnail and filename cells. "File" sorts (there's a real column
// beneath it) but its position is fixed, same as the trailing delete column.
const LEAD_HEADERS: {
  label: string;
  sort?: SortColumn;
}[] = [
  { label: "" }, // drag handle
  { label: "" }, // reveal button
  { label: "" }, // thumbnail / play button
  { label: "File", sort: "file" },
];
export interface ResultsTableProps {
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
  scrollRef?: MutableRef<TableScrollHandle | null>;
  onRenderedPaths?: (paths: string[]) => void;
  indexingTags?: boolean;
  /// `null` means the natural/manual (drag-reordered) order — lifted up to
  /// App.tsx (not owned here) because Play/Previous/Next and the natural
  /// end-of-track auto-advance need to walk the exact same order this table
  /// is showing, not a copy only this component knows about. See
  /// tableSort.ts's doc comment.
  sort: SortState | null;
  onSortChange: (column: SortColumn) => void;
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
  onInspect: (path: string) => void;
  onStartRename: (path: string) => void;
  onCancelRename: () => void;
  onSubmitRename: (path: string, newStem: string) => void;
  onReorder: (order: string[]) => void;
  onReveal: (path: string) => void;
  onTogglePlay: (path: string) => void;
  onDelete: (path: string, isSelected: boolean) => void;
}
export function ResultsTable(props: ResultsTableProps) {
  const tableRef = { current: null } as {
    current: HTMLTableElement | null;
  };
  const orderedPaths = createMemo(() => props.files.map((f) => f.path));
  const resetKey = createMemo(() => JSON.stringify([props.filterKey, props.sort]));
  const { pages, window: tableWindowState } = usePaginatedTableWindow(
    () => props.displayedFiles,
    resetKey,
    () => props.editingPath,
    tableRef,
    props.scrollRef,
    props.onRenderedPaths,
  );
  const noMatches = createMemo(() => props.files.length > 0 && props.displayedFiles.length === 0);
  // Tracks only the most recent click on *a* name cell — clicking a
  // different row's name in between resets eligibility for both, same as
  // Finder: the "second click" has to be the second click on that same row.
  const rowDragState = useRowDrag({
    tableRef,
    get orderedPaths() {
      return orderedPaths();
    },
    get selectedPaths() {
      return props.selectedPaths;
    },
    get onReorder() {
      return props.onReorder;
    },
  });
  const showMd5 = createMemo(() => props.files.some((f) => f.flac_md5 != null));
  const showBadge = createMemo(() => props.files.some((f) => f.badge != null));
  // Quality/MD5 additionally require relevant data, even when enabled.
  const columnPrefsState = useColumnPrefs();
  const middleColumns = createMemo(() =>
    columnPrefsState.visibleColumns
      .filter((col) => {
        if (col.conditional === "badge") return showBadge();
        if (col.conditional === "md5") return showMd5();
        return true;
      })
      .map((column): ColumnDef =>
        column.key === "albumLoudness"
          ? {
              ...column,
              render: (file, tag) => column.render(file, tag, props.albumLevels?.get(file.path)),
            }
          : column,
      ),
  );
  // A filter only changes which rows are visible; it must not reset the
  // layout. A new result set, or a user column change, gets one fresh natural
  // sizing pass before widths are fixed for scrolling.
  const columnKeys = createMemo(() =>
    middleColumns()
      .map((col) => col.key)
      .join(","),
  );
  const resultSetKey = createMemo(() =>
    props.files
      .map((file) => file.path)
      .sort()
      .join("\u0000"),
  );
  const columnLayoutKey = createMemo(() => `${columnKeys()}\u0001${resultSetKey()}`);
  const columnWidths = useTableColumnWidths(
    () => tableRef,
    () => columnLayoutKey(),
  );
  const [colMenu, setColMenu] = createSignal<{
    x: number;
    y: number;
  } | null>(null);
  const columnDragState = useColumnDrag({
    get onReorder() {
      return columnPrefsState.reorder;
    },
  });
  const totalColumns = createMemo(() => LEAD_HEADERS.length + middleColumns().length + 1); // +1: delete button
  const widthsLocked = createMemo(() => columnWidths().length === totalColumns());
  const tableClassName = createMemo(
    () =>
      [props.sort ? "sorted" : "", widthsLocked() ? "column-widths-locked" : ""]
        .filter(Boolean)
        .join(" ") || undefined,
  );
  const tableMinWidth = createMemo(() =>
    widthsLocked()
      ? `${Math.ceil(columnWidths().reduce((total, width) => total + width, 0))}px`
      : undefined,
  );
  const sortIndicator = (col?: SortColumn) =>
    col &&
    props.sort?.column === col &&
    (props.sort.direction === "asc" ? (
      <ChevronDown size={12} strokeWidth={2.4} />
    ) : (
      <ChevronUp size={12} strokeWidth={2.4} />
    ));
  const table = (
    // Dropping audio anywhere on this list adds it, the same way the
    // empty-state dropzone this replaces does — see dropZones.ts.
    <div
      ref={(element) => {
        tableWindowState.viewportRef.current = element;
      }}
      onScroll={tableWindowState.onScroll}
      class="table-wrap"
      {...dropZone("list")}
    >
      <table
        ref={(element) => {
          tableRef.current = element;
        }}
        class={tableClassName()}
        style={tableMinWidth() ? { "min-width": tableMinWidth() } : undefined}
        aria-rowcount={props.displayedFiles.length + 1}
      >
        <colgroup>
          {columnWidths().map((width) => (
            <col style={{ width: `${width}px` }} />
          ))}
        </colgroup>
        <thead
          onContextMenu={(ev) => {
            ev.preventDefault();
            setColMenu({ x: ev.clientX, y: ev.clientY });
          }}
        >
          <tr>
            {LEAD_HEADERS.map((h) =>
              h.sort ? (
                <th>
                  <button
                    type="button"
                    class="th-sort"
                    onClick={() => props.onSortChange(h.sort as SortColumn)}
                  >
                    {h.label}
                    {sortIndicator(h.sort)}
                  </button>
                </th>
              ) : (
                <th>{h.label}</th>
              ),
            )}
            {middleColumns().map((col) => (
              <th
                data-col-key={col.key}
                class={
                  columnDragState.dragState.key === col.key && columnDragState.dragState.dragging
                    ? "col-dragging"
                    : columnDragState.dragState.dropTarget?.key === col.key
                      ? columnDragState.dragState.dropTarget.before
                        ? "col-drop-before"
                        : "col-drop-after"
                      : undefined
                }
                onMouseDown={(ev) => columnDragState.onColumnMouseDown(col.key, ev)}
              >
                {col.sort ? (
                  <button
                    type="button"
                    class="th-sort"
                    onClick={() => {
                      if (columnDragState.consumeClickSuppression()) return;
                      props.onSortChange(col.sort as SortColumn);
                    }}
                  >
                    {col.label}
                    {sortIndicator(col.sort)}
                  </button>
                ) : (
                  col.label
                )}
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {noMatches() && (
            <tr>
              <td class="no-matches muted" colSpan={totalColumns()}>
                {props.indexingTags ? "Searching tags…" : "No files match the filter."}
              </td>
            </tr>
          )}
          <TableRows
            {...props}
            displayedFiles={pages.rows()}
            pageOffset={pages.offset()}
            indices={tableWindowState.indices}
            offsets={tableWindowState.offsets}
            columns={middleColumns()}
            totalColumns={totalColumns()}
            drag={rowDragState}
          />
        </tbody>
      </table>
      <ColumnMenu
        open={colMenu() != null}
        x={colMenu()?.x ?? 0}
        y={colMenu()?.y ?? 0}
        rows={columnPrefsState.menuRows}
        onToggle={columnPrefsState.toggle}
        onClose={() => setColMenu(null)}
      />
    </div>
  );
  return (
    <>
      <Show when={pages.count() > 1}>
        <ResultsPagination
          page={pages.index()}
          pages={pages.count()}
          offset={pages.offset()}
          count={pages.rows().length}
          total={props.displayedFiles.length}
          disabled={props.editingPath != null}
          onPage={pages.select}
        />
      </Show>
      {table}
    </>
  );
}
