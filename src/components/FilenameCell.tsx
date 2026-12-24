import { Unlink } from "lucide-solid";
import { Show, createMemo } from "solid-js";
import { InlineCellEditor } from "./InlineCellEditor";
import { splitStem } from "../format";
import type { FileAnalysis } from "../types";
import "./FilenameCell.css";

interface Props {
  file: FileAnalysis;
  editing: boolean;
  canRename: boolean;
  busy: boolean;
  missing: boolean;
  onCancel: () => void;
  onSubmit: (stem: string) => void;
}
/** A path-keyed editor keeps its draft and focus through unrelated table updates. */
export function FilenameCell(props: Props) {
  const parts = createMemo(() => splitStem(props.file.file_name));
  return (
    <td
      class={
        props.editing
          ? "fname fname-editing inline-cell-editing"
          : props.missing
            ? "fname fname-missing"
            : "fname"
      }
      classList={{ "fname-renamable": props.canRename }}
      title={
        props.editing
          ? undefined
          : props.missing
            ? `Not found: ${props.file.path}`
            : props.file.path
      }
    >
      <span class="fname-label inline-cell-label">
        {props.missing && <Unlink class="fname-missing-icon" size={12} strokeWidth={1.8} />}
        {props.file.file_name}
      </span>
      <Show when={props.editing}>
        <InlineCellEditor
          value={parts().stem}
          suffix={parts().ext}
          label="File name"
          inputClass="fname-input"
          busy={props.busy}
          onCancel={props.onCancel}
          onSubmit={props.onSubmit}
        />
      </Show>
    </td>
  );
}
