import { For, Show, createMemo, type Component } from "solid-js";
import type { ColumnDef } from "./resultColumns";
import type { TagTableColumn } from "./tagTableColumns";

export interface GridRowProps<T> {
  file: T;
  rowIndex: number;
  columns: ColumnDef[];
  tagColumns: readonly TagTableColumn[];
}

type Props<T> = Pick<GridRowProps<T>, "columns" | "tagColumns"> & {
  displayedFiles: T[];
  row: Component<GridRowProps<T>>;
  pageOffset: number;
  indices: number[];
  offsets: number[];
  totalColumns: number;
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
export function TableRows<T extends { path: string }>(props: Props<T>) {
  const Row = props.row;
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
  const rows = (
    <For each={paths()}>
      {(path, position) => {
        const index = () => positions().get(path) ?? 0;
        // `paths` and `positions` derive from the same complete list; For retires removed paths.
        const file = () => props.displayedFiles[index()]!;
        const gap = () => {
          const before = position() === 0 ? 0 : props.offsets[props.indices[position() - 1] + 1];
          return Math.max(0, props.offsets[index()] - before);
        };
        return (
          <>
            <TableRowSpacer height={gap()} columns={props.totalColumns} />
            <Row
              file={file()}
              rowIndex={props.pageOffset + index() + 2}
              columns={props.columns}
              tagColumns={props.tagColumns}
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
