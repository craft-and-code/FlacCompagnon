import { ChevronDown } from "lucide-solid";
import type { ColumnKey } from "./resultColumns";
import type { SortColumn, SortState } from "./tableSort";
import type { useColumnDrag } from "./useColumnDrag";

export interface ColumnHeaderProps {
  col: { key?: ColumnKey; label: string; sort?: SortColumn };
  drag: ReturnType<typeof useColumnDrag>;
  sort: SortState | null;
  onSort: (col: SortColumn) => void;
}

const HINT = "Hold and drag to move this column";

export function ColumnHeader(props: ColumnHeaderProps) {
  const className = () => {
    const key = props.col.key;
    if (!key) return;
    const state = props.drag.dragState;
    if (state.key === key && state.dragging) return "col-dragging";
    if (state.dropTarget?.key === key) {
      return state.dropTarget.before ? "col-drop-before" : "col-drop-after";
    }
  };
  const sortOrder = () => {
    if (!props.sort || props.sort.column !== props.col.sort) return;
    return props.sort.direction === "asc" ? "ascending" : "descending";
  };
  return (
    <th
      scope="col"
      data-col-key={props.col.key}
      class={className()}
      aria-sort={sortOrder()}
      title={props.col.key ? (props.col.sort ? `Click to sort · ${HINT}` : HINT) : undefined}
      onMouseDown={(event) => {
        if (props.col.key) props.drag.onColumnMouseDown(props.col.key, event);
      }}
    >
      {props.col.sort ? (
        <button
          type="button"
          class="th-sort"
          aria-description="Sortable"
          onClick={(event) => {
            const sort = props.col.sort;
            if (!sort || (props.col.key && props.drag.consumeClickSuppression(event))) return;
            props.onSort(sort);
          }}
        >
          {props.col.label}
          <ChevronDown class="th-sort-chevron" size={12} strokeWidth={2.4} aria-hidden="true" />
        </button>
      ) : (
        props.col.label
      )}
    </th>
  );
}
