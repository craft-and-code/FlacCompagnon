import { createMemo, createSignal, For, Show } from "solid-js";
import type { MutableRef } from "../handles";
import { ColumnHeader } from "./ColumnHeader";
import { ColumnMenu } from "./ColumnMenu";
import { dropZone } from "./dropZones";
import "./ResultsTable.css";
import { ResultsPagination } from "./ResultsPagination";
import type { ColumnDef } from "./resultColumns";
import { TableRows, type GridRowProps } from "./TableRows";
import type { ListedFile, SortColumn } from "./tableSort";
import { useColumnDrag } from "./useColumnDrag";
import { useColumnPreferences, useColumnPrefs } from "./useColumnPrefs";
import { usePaginatedTableWindow } from "./usePaginatedTableWindow";
import { useTableColumnWidths } from "./useTableColumnWidths";
import type { Component, JSX } from "solid-js";
import { useLanguage } from "../inspection/translation";
import type { ResultsTableProps } from "./ResultsTable";

type Props<T extends ListedFile> = Pick<
  ResultsTableProps,
  | "filterKey"
  | "sort"
  | "onSortChange"
  | "onManualOrder"
  | "albumLevels"
  | "scrollRef"
  | "onRenderedPaths"
  | "indexingTags"
  | "tagEditor"
  | "tagColumns"
  | "dragOver"
> & {
  files: T[];
  displayedFiles: T[];
  tableRef?: MutableRef<HTMLTableElement | null>;
  editingPath?: string | null;
  dragDisabled?: boolean;
  readOnlyColumns?: ColumnDef[];
  row: Component<GridRowProps<T>>;
  children?: JSX.Element;
};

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

/** Desktop and local browser analyses share column layout, paging and row identity. */
export function ResultsGrid<T extends ListedFile>(props: Props<T>) {
  const t = useLanguage();
  const tableRef = props.tableRef ?? { current: null };
  const readOnly = !!props.readOnlyColumns;
  const resetKey = createMemo(() => JSON.stringify([props.filterKey, props.sort]));
  const { pages, window: tableWindowState } = usePaginatedTableWindow(
    () => props.displayedFiles,
    resetKey,
    () => props.editingPath ?? props.tagEditor?.editing()?.path ?? null,
    tableRef,
    props.scrollRef,
    props.onRenderedPaths,
  );
  const noMatches = createMemo(() => props.files.length > 0 && props.displayedFiles.length === 0);
  const showMd5 = createMemo(() => props.files.some((f) => f.flac_md5 != null));
  const showBadge = createMemo(() => props.files.some((f) => f.badge != null));
  // Quality/MD5 additionally require relevant data, even when enabled.
  const columnPrefsState = readOnly
    ? useColumnPreferences(() => props.readOnlyColumns ?? [], "browserResultColumns")
    : useColumnPrefs();
  const tagPrefs = readOnly
    ? undefined
    : useColumnPreferences(() => props.tagColumns ?? [], "tagTableColumns");
  const prefs = () => (props.tagEditor && tagPrefs ? tagPrefs : columnPrefsState);
  const visibleTagColumns = () => tagPrefs?.visibleColumns ?? [];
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
  const columns = () => (props.tagEditor ? visibleTagColumns() : middleColumns());
  const resultSetKey = createMemo(() =>
    props.files
      .map((file) => file.path)
      .sort()
      .join("\u0000"),
  );
  // Column widths measured while waiting only contain the header widths.
  const measured = () => readOnly && props.files.filter((file) => !("unmeasured" in file)).length;
  const columnLayoutKey = createMemo(() =>
    JSON.stringify([columns().map((column) => column.key), resultSetKey(), measured()]),
  );
  const columnWidths = useTableColumnWidths(
    () => tableRef,
    columnLayoutKey,
    createMemo(() => props.displayedFiles.some((file) => !("unmeasured" in file))),
  );
  const [colMenu, setColMenu] = createSignal<{
    x: number;
    y: number;
  } | null>(null);
  const columnDragState = useColumnDrag({
    get onReorder() {
      return prefs().reorder;
    },
  });
  const lead = readOnly
    ? [{ label: "" }, { label: t("File", "Fichier"), sort: "file" as const }]
    : LEAD_HEADERS;
  const headers = () => [...lead, ...columns()];
  const totalColumns = createMemo(() => headers().length + (readOnly ? 0 : 1)); // +1: delete button
  const widthsLocked = createMemo(() => columnWidths().length === totalColumns());
  const tableClassName = createMemo(
    () =>
      [props.dragDisabled ? "drag-disabled" : "", widthsLocked() ? "column-widths-locked" : ""]
        .filter(Boolean)
        .join(" ") || undefined,
  );
  const tableMinWidth = createMemo(() =>
    widthsLocked()
      ? `${Math.ceil(columnWidths().reduce((total, width) => total + width, 0))}px`
      : undefined,
  );
  const table = (
    // Dropping audio anywhere on this list adds it, the same way the
    // empty-state dropzone this replaces does — see dropZones.ts.
    <div
      ref={(element) => {
        tableWindowState.viewportRef.current = element;
      }}
      onScroll={tableWindowState.onScroll}
      class="table-wrap"
      role={readOnly ? "region" : undefined}
      aria-label={readOnly ? t("Analysis results", "Résultats d’analyse") : undefined}
      tabIndex={readOnly ? 0 : undefined}
      classList={{ "table-wrap-drop": !!props.dragOver }}
      {...(readOnly ? {} : dropZone(props.tagEditor ? "tags" : "list"))}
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
            <For each={headers()}>
              {(col) => (
                <ColumnHeader
                  col={col}
                  drag={columnDragState}
                  sort={props.sort}
                  onSort={props.onSortChange}
                />
              )}
            </For>
            {!readOnly && <th />}
          </tr>
        </thead>
        <tbody>
          {noMatches() && (
            <tr>
              <td class="no-matches muted" colSpan={totalColumns()}>
                <span>
                  {props.indexingTags
                    ? "Searching tags…"
                    : t("No files match the filter.", "Aucun fichier ne correspond au filtre.")}
                </span>
              </td>
            </tr>
          )}
          <TableRows
            row={props.row}
            displayedFiles={pages.rows()}
            pageOffset={pages.offset()}
            indices={tableWindowState.indices}
            offsets={tableWindowState.offsets}
            columns={middleColumns()}
            tagColumns={visibleTagColumns()}
            totalColumns={totalColumns()}
          />
        </tbody>
      </table>
      <ColumnMenu
        open={colMenu() != null}
        x={colMenu()?.x ?? 0}
        y={colMenu()?.y ?? 0}
        rows={prefs().menuRows}
        onToggle={prefs().toggle}
        onManualOrder={props.sort ? props.onManualOrder : undefined}
        onClose={() => setColMenu(null)}
      />
      {props.children}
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
          disabled={props.editingPath != null || props.tagEditor?.editing() != null}
          onPage={pages.select}
        />
      </Show>
      {table}
    </>
  );
}
