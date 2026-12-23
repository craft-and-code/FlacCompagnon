import { For, Show, createMemo } from "solid-js";
import { RENAME_CLICK_GAP_MS } from "./useTrackInspection";
import { ResultRow } from "./ResultRow";
import type { ResultsTableProps } from "./ResultsTable";
import type { ColumnDef } from "./resultColumns";
import type { useRowDrag } from "./useRowDrag";

type Props = Pick<
  ResultsTableProps,
  | "displayedFiles"
  | "filterControls"
  | "covers"
  | "tags"
  | "nowPlaying"
  | "selectedPaths"
  | "editingPath"
  | "renameBusy"
  | "trackActionsDisabled"
  | "missing"
  | "onSelectRow"
  | "onInspect"
  | "onStartRename"
  | "onCancelRename"
  | "onSubmitRename"
  | "onReveal"
  | "onTogglePlay"
  | "onDelete"
> & {
  pageOffset: number;
  indices: number[];
  offsets: number[];
  columns: ColumnDef[];
  totalColumns: number;
  drag: ReturnType<typeof useRowDrag>;
  onRowContextMenu: (path: string, event: MouseEvent) => void;
};

function TableRowSpacer(props: { height: number; columns: number }) {
  return (
    <Show when={props.height > 0}>
      <tr class="table-spacer" aria-hidden="true">
        <td colSpan={props.columns} style={{ height: `${props.height}px` }} />
      </tr>
    </Show>
  );
}

/** Path-keyed rows preserve an active editor when selection, tags or the viewport change. */
export function TableRows(props: Props) {
  const selected = createMemo(() => new Set(props.selectedPaths));
  const dragging = createMemo(
    () => new Set(props.drag.dragState.active ? props.drag.dragState.paths : []),
  );
  const positions = createMemo(
    () => new Map(props.displayedFiles.map((file, index) => [file.path, index])),
  );
  const paths = createMemo(() =>
    props.indices
      .map((index) => props.displayedFiles[index]?.path)
      .filter((path): path is string => path != null),
  );
  const trailingGap = () =>
    props.offsets[props.displayedFiles.length] -
    (props.offsets[(props.indices[props.indices.length - 1] ?? -1) + 1] ?? 0);
  let lastRowClick: { path: string; time: number } | null = null;

  const rows = (
    <For each={paths()}>
      {(path, position) => {
        const index = () => positions().get(path) ?? 0;
        // `paths` and `positions` derive from the same complete list; For retires removed paths.
        const file = () => props.displayedFiles[index()]!;
        const canRename = () =>
          selected().has(path) &&
          props.selectedPaths.length === 1 &&
          !props.trackActionsDisabled &&
          !props.editingPath &&
          !props.missing.has(path);
        const gap = () => {
          const before = position() === 0 ? 0 : props.offsets[props.indices[position() - 1] + 1];
          return Math.max(0, props.offsets[index()] - before);
        };
        return (
          <>
            <TableRowSpacer height={gap()} columns={props.totalColumns} />
            <ResultRow
              file={file()}
              rowIndex={props.pageOffset + index() + 2}
              cover={props.covers.get(path)}
              tag={props.tags.get(path) ?? null}
              columns={props.columns}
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
                props.drag.dragState.dropTarget?.path === path
                  ? props.drag.dragState.dropTarget.before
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
              onMouseDown={(event) => props.drag.onRowMouseDown(path, event)}
              onInspect={(finding) => {
                lastRowClick = null;
                if (!props.trackActionsDisabled && !props.editingPath) props.onInspect(path, finding);
              }}
              onContextMenu={(event) => props.onRowContextMenu(path, event)}
              onRowClick={(event) => {
                if (props.drag.consumeClickSuppression()) return;
                const clickedName = (event.target as HTMLElement).closest(".fname") != null;
                const plainClick =
                  event.detail < 2 &&
                  !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
                const spaced =
                  lastRowClick?.path !== path ||
                  event.timeStamp - lastRowClick.time > RENAME_CLICK_GAP_MS;
                lastRowClick = plainClick && !props.trackActionsDisabled
                  ? { path, time: event.timeStamp }
                  : null;
                if (clickedName && plainClick && spaced && canRename()) {
                  props.onStartRename(path);
                } else props.onSelectRow(path, event);
              }}
            />
          </>
        );
      }}
    </For>
  );
  return (
    <>
      {rows}
      <TableRowSpacer height={trailingGap()} columns={props.totalColumns} />
    </>
  );
}
