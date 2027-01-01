import { For } from "solid-js";
import type { TagSet } from "../types";
import type { Finding } from "../inspection/evidence";
import type { ResultFilterControls } from "./resultFilters";
import type { ColumnDef } from "./resultColumns";
import { ResultFilterBadge } from "./ResultFilterBadge";
import type { ListedFile } from "./tableSort";

type ValuesProps = {
  file: ListedFile;
  columns: ColumnDef[];
  tag?: TagSet | null;
  filterControls?: ResultFilterControls;
  onInspect?: (finding: Finding) => void;
};

export function isInspectionClick(event: MouseEvent) {
  return (
    !event.button &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !(event.target as Element).closest("button, a, input, select, textarea, .drag-handle")
  );
}

export function ResultValues(props: ValuesProps) {
  return (
    <>
      {props.file.error ? (
        props.columns.length > 0 && (
          <td colSpan={props.columns.length} class="c-bad">
            <ResultFilterBadge filter="Error" controls={props.filterControls}>
              Error
            </ResultFilterBadge>{" "}
            {props.file.error}
          </td>
        )
      ) : (
        <For each={props.columns}>
          {(col) => (
            <>
              {!("unmeasured" in props.file) &&
                col.render(
                  props.file,
                  props.tag ?? null,
                  undefined,
                  props.onInspect,
                  props.filterControls,
                )}
            </>
          )}
        </For>
      )}
    </>
  );
}
