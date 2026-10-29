import { createEffect, createSignal, on } from "solid-js";
// One row of the extended-tags pop-in: the tag's raw key, its value, and a
// copy button. Clicking anywhere on the row selects it — selection is what
// the pop-in's grouped +/− buttons act on (see ExtendedTagsModal), mirroring
// Mp3tag's own extended-tags list rather than a per-row remove button.
//
// Clicking the *value* opens it for editing straight away. It used to take
// two well-spaced clicks, borrowed from the inline file-rename field, but the
// two situations are not alike: renaming happens in a table where a click is
// mostly for selecting and an accidental rename is disruptive, whereas this
// pop-in exists to edit and its whole session is discarded by Cancel.
//
// The value is not selectable text (deliberately — the row is a click
// target), so the copy button is the only way to get a value out. That makes
// it part of the row's job rather than a convenience: without it, something
// like an AcoustID fingerprint can be read on screen and nowhere else.
import { Copy } from "lucide-solid";
import { IconButton } from "./IconButton";
import type { ExtendedRow } from "./tagSelection";
export interface ExtendedTagRowProps {
  row: ExtendedRow;
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onStartEdit: () => void;
  onSubmit: (value: string) => void;
  onCancelEdit: () => void;
  /// Copies this row's value. The row reports the intent; the pop-in owns the
  /// clipboard call and the toast, so the feedback matches every other
  /// confirmation in the app.
  onCopy: () => void;
}
export function ExtendedTagRow(props: ExtendedTagRowProps) {
  const [draft, setDraft] = createSignal("");
  const inputRef = { current: null } as {
    current: HTMLInputElement | null;
  };
  createEffect(
    on(
      () => [props.editing, props.row.value, props.row.mixed],
      () => {
        if (!props.editing) return;
        setDraft(props.row.mixed ? "" : props.row.value);
        inputRef.current?.focus();
        inputRef.current?.select();
      },
    ),
  );
  return (
    // `data-key` is what keyboard navigation scrolls to — see
    // useExtendedTagsKeyboard. Kept on the row rather than looked up by
    // index so it survives the list being filtered or reordered.
    <div
      class={props.selected ? "ext-row selected" : "ext-row"}
      data-key={props.row.key}
      onClick={props.onSelect}
    >
      <div class="ext-key">{props.row.key}</div>
      {props.editing ? (
        <input
          ref={(element) => {
            inputRef.current = element;
          }}
          type="text"
          class="ext-value-input"
          value={draft()}
          placeholder={props.row.mixed ? "Multiple values" : ""}
          onInput={(ev) => setDraft(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === "Escape") {
              ev.preventDefault();
              props.onCancelEdit();
            } else if (ev.key === "Enter") {
              ev.preventDefault();
              props.onSubmit(draft());
            }
          }}
          onBlur={() => props.onSubmit(draft())}
        />
      ) : (
        <div
          class={props.row.mixed ? "ext-value ext-mixed" : "ext-value"}
          onClick={props.onStartEdit}
        >
          {props.row.mixed ? "Multiple values" : props.row.value}
        </div>
      )}
      {/* Outside the editing branch on purpose: while a row is being edited
              the text is selectable in the input, so the button has nothing left
              to offer and would only compete with Enter/Escape. `stopPropagation`
              keeps the click from also selecting the row underneath. */}
      {!props.editing && (
        <span class="ext-copy" onClick={(ev) => ev.stopPropagation()}>
          <IconButton
            icon={<Copy size={13} strokeWidth={1.7} />}
            title={
              props.row.mixed
                ? "The selected files disagree — nothing to copy"
                : `Copy ${props.row.key}`
            }
            disabled={props.row.mixed}
            onClick={props.onCopy}
          />
        </span>
      )}
    </div>
  );
}
