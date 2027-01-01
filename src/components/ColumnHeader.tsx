import { ChevronDown, Layers } from "lucide-solid";
import { useLanguage } from "../inspection/translation";
import type { SortColumn, SortState } from "./tableSort";
import type { useColumnDrag } from "./useColumnDrag";

export interface ColumnHeaderProps {
  col: { key?: string; label: string; sort?: SortColumn };
  drag?: ReturnType<typeof useColumnDrag>;
  sort: SortState | null;
  onSort: (col: SortColumn) => void;
}

export function ColumnHeader(props: ColumnHeaderProps) {
  const t = useLanguage();
  const hint = t(
    "Hold and drag to move this column",
    "Maintenez et faites glisser pour déplacer cette colonne",
  );
  const className = () => {
    const key = props.col.key;
    if (!key) return;
    const state = props.drag?.dragState;
    if (!state) return;
    if (state.key === key && state.dragging) return "col-dragging";
    if (state.dropTarget?.key === key) {
      return state.dropTarget.before ? "col-drop-before" : "col-drop-after";
    }
  };
  const sortOrder = () => {
    if (!props.sort || props.sort.column !== props.col.sort) return;
    if (props.sort.byAlbum) return "other";
    return props.sort.direction === "asc" ? "ascending" : "descending";
  };
  const grouped = () => sortOrder() === "other";
  return (
    <th
      scope="col"
      data-col-key={props.col.key}
      class={className()}
      aria-sort={sortOrder()}
      title={
        props.col.sort === "file"
          ? t(
              "Click to cycle: File A–Z, File Z–A, by album",
              "Trier par fichier de A à Z, de Z à A ou par album",
            )
          : props.col.key && props.drag
            ? props.col.sort
              ? t("Click to sort", "Cliquer pour trier") + " · " + hint
              : hint
            : undefined
      }
      onMouseDown={(event) => {
        if (props.col.key) props.drag?.onColumnMouseDown(props.col.key, event);
      }}
    >
      {props.col.sort ? (
        <button
          type="button"
          class="th-sort"
          aria-description={
            grouped()
              ? t("Sorted by album, then file name", "Trié par album puis par fichier")
              : t("Sortable", "Triable")
          }
          onClick={(event) => {
            const sort = props.col.sort;
            if (!sort || (props.col.key && props.drag?.consumeClickSuppression(event))) return;
            event.currentTarget.focus({ preventScroll: true });
            props.onSort(sort);
          }}
        >
          {props.col.label}
          {grouped() ? (
            <Layers class="th-sort-chevron" size={12} aria-hidden="true" />
          ) : (
            <ChevronDown class="th-sort-chevron" size={12} strokeWidth={2.4} aria-hidden="true" />
          )}
        </button>
      ) : (
        props.col.label
      )}
    </th>
  );
}
