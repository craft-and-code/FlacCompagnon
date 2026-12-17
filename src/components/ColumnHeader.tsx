import { GripVertical } from "lucide-solid";
import type { JSX } from "solid-js";
import type { ColumnDef } from "./resultColumns";
import type { SortColumn } from "./tableSort";
import type { useColumnDrag } from "./useColumnDrag";

export interface ColumnHeaderProps {
  col: ColumnDef;
  drag: ReturnType<typeof useColumnDrag>;
  sortIndicator: (col?: SortColumn) => JSX.Element;
  onSort: (col: SortColumn) => void;
}

// Moving a column has always been a press-and-hold on its header, but
// nothing on screen said so. The grip that appears on hover and the tooltip
// make the gesture discoverable without adding a control to every header.
const HINT = "Hold and drag to move this column";

/** One reorderable header cell of the results table. */
export function ColumnHeader(props: ColumnHeaderProps) {
  const state = () => props.drag.dragState;
  const className = () =>
    state().key === props.col.key && state().dragging
      ? "col-dragging"
      : state().dropTarget?.key === props.col.key
        ? state().dropTarget?.before
          ? "col-drop-before"
          : "col-drop-after"
        : undefined;
  const grip = <GripVertical class="col-grip" size={12} strokeWidth={2} aria-hidden="true" />;
  return (
    <th
      data-col-key={props.col.key}
      class={className()}
      title={props.col.sort ? `Click to sort · ${HINT}` : HINT}
      onMouseDown={(ev) => props.drag.onColumnMouseDown(props.col.key, ev)}
    >
      {props.col.sort ? (
        <button
          type="button"
          class="th-sort"
          onClick={() => {
            if (props.drag.consumeClickSuppression()) return;
            props.onSort(props.col.sort as SortColumn);
          }}
        >
          {grip}
          {props.col.label}
          {props.sortIndicator(props.col.sort)}
        </button>
      ) : (
        <span class="th-plain">
          {grip}
          {props.col.label}
        </span>
      )}
    </th>
  );
}
