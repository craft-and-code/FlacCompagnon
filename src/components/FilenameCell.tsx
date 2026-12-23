import { Unlink } from "lucide-solid";
import { Show, createEffect, createMemo, createSignal, on } from "solid-js";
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
const stop = (event: MouseEvent) => event.stopPropagation();

/** A path-keyed editor keeps its draft and focus through unrelated table updates. */
export function FilenameCell(props: Props) {
  const [draft, setDraft] = createSignal("");
  let input: HTMLInputElement | undefined;
  const editScope = createMemo(() => (props.editing ? props.file.file_name : null));
  const extension = createMemo(() => splitStem(props.file.file_name).ext);
  createEffect(
    on(editScope, (name) => {
      if (name == null) return;
      setDraft(splitStem(name).stem);
      const field = input;
      // Selecting before Solid applies the new value leaves the caret at the end.
      queueMicrotask(() => {
        if (!field?.isConnected) return;
        field.focus({ preventScroll: true });
        field.select();
      });
    }),
  );
  return (
    <td
      class={
        props.editing
          ? "fname fname-editing"
          : props.missing
            ? "fname fname-missing has-tip"
            : "fname has-tip"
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
      <span class="fname-label">
        {props.missing && <Unlink class="fname-missing-icon" size={12} strokeWidth={1.8} />}
        {props.file.file_name}
      </span>
      <Show when={props.editing}>
        <div class="fname-editor">
          <input
            ref={input}
            type="text"
            class="fname-input"
            aria-label="File name"
            value={draft()}
            readonly={props.busy}
            onMouseDown={stop}
            onClick={stop}
            onInput={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                props.onCancel();
              }
              if (event.key === "Enter") {
                event.preventDefault();
                props.onSubmit(draft());
              }
            }}
            onBlur={() => props.onCancel()}
          />
          {extension() && <span class="fname-ext">{extension()}</span>}
        </div>
      </Show>
    </td>
  );
}
