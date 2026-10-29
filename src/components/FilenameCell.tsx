import { Unlink } from "lucide-solid";
import { Show, createEffect, createMemo, createSignal, on } from "solid-js";
import { splitStem } from "../format";
import type { FileAnalysis } from "../types";
import "./FilenameCell.css";

interface Props {
  file: FileAnalysis;
  editing: boolean;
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
      input?.focus();
      input?.select();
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
      title={
        props.editing
          ? undefined
          : props.missing
            ? `Not found: ${props.file.path}`
            : props.file.path
      }
    >
      <Show
        when={props.editing}
        fallback={
          <>
            {props.missing && <Unlink class="fname-missing-icon" size={12} strokeWidth={1.8} />}
            {props.file.file_name}
          </>
        }
      >
        <input
          ref={input}
          type="text"
          class="fname-input"
          value={draft()}
          readonly={props.busy}
          onMouseDown={stop}
          onClick={stop}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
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
      </Show>
    </td>
  );
}
