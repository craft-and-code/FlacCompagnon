import { createSignal, onMount } from "solid-js";
import "./InlineCellEditor.css";

interface Props {
  value: string;
  label: string;
  busy: boolean;
  suffix?: string;
  inputMode?: "numeric";
  multiline?: boolean;
  choices?: readonly string[];
  inputClass?: string;
  stageOnBlur?: boolean;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}

/** The cell's existing label still occupies the layout behind this editor. */
export function InlineCellEditor(props: Props) {
  const initial = props.value;
  const [draft, setDraft] = createSignal(initial);
  let ignoreBlur = false;
  let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | undefined;
  onMount(() => {
    const field = input;
    queueMicrotask(() => {
      if (!field?.isConnected) return;
      field.focus({ preventScroll: true });
      if ("select" in field) field.select();
    });
  });
  const submit = () => {
    if (props.stageOnBlur && draft() === initial) props.onCancel();
    else props.onSubmit(draft());
  };
  const control = {
    get value() {
      return draft();
    },
    get class() {
      return ["inline-cell-input", props.inputClass].filter(Boolean).join(" ");
    },
    get "aria-label"() {
      return props.label;
    },
    onInput: (
      event: InputEvent & {
        currentTarget: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      },
    ) => setDraft(event.currentTarget.value),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.isComposing || props.busy) return;
      if (event.key === "Escape") {
        event.preventDefault();
        ignoreBlur = true;
        props.onCancel();
      } else if (event.key === "Enter" && !(props.multiline && event.shiftKey)) {
        event.preventDefault();
        if (props.stageOnBlur) ignoreBlur = true;
        submit();
      }
    },
    onBlur: () => {
      if (props.busy || ignoreBlur) return;
      if (props.stageOnBlur) submit();
      else props.onCancel();
    },
  };
  return (
    <div
      class="inline-cell-editor"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {props.choices ? (
        <select
          ref={(el) => {
            input = el;
          }}
          {...control}
          disabled={props.busy}
          onChange={(event) => {
            if (props.busy) return;
            if (props.stageOnBlur) setDraft(event.currentTarget.value);
            else props.onSubmit(event.currentTarget.value);
          }}
        >
          {props.choices.map((choice) => (
            <option value={choice}>{choice}</option>
          ))}
        </select>
      ) : props.multiline ? (
        <textarea
          ref={(el) => {
            input = el;
          }}
          {...control}
          rows={1}
          readonly={props.busy}
        />
      ) : (
        <input
          ref={(el) => {
            input = el;
          }}
          {...control}
          type="text"
          inputmode={props.inputMode}
          readonly={props.busy}
        />
      )}
      {props.suffix && <span class="inline-cell-suffix">{props.suffix}</span>}
    </div>
  );
}
