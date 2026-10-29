import { createMemo } from "solid-js";
// A single editable tag field.
//
// "Mixed" means the selection doesn't agree on this tag: the box is left empty
// so saving it untouched can't clobber the files that had a different value,
// and the disagreement is shown instead — a badge where there's room, a
// compact "≠" placeholder in the narrow ones.
import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import "./TagField.css";
export interface TagFieldValue {
  value: string;
  mixed: boolean;
}
export interface TagFieldProps extends TagFieldValue {
  label: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  numeric?: boolean;
  /// Half-width variant, laid out two to a row.
  narrow?: boolean;
}
export function TagField(props: TagFieldProps) {
  const placeholder = createMemo(() =>
    props.mixed ? (props.narrow ? "≠" : "Multiple values") : "",
  );
  const inputRef = { current: null } as {
    current: HTMLInputElement | null;
  };
  const textareaRef = { current: null } as {
    current: HTMLTextAreaElement | null;
  };
  const clearAndFocus = () => {
    props.onChange("");
    (props.multiline ? textareaRef : inputRef).current?.focus();
  };
  return (
    <div class={props.narrow ? "tag-field tag-field-narrow" : "tag-field"}>
      <div class="tag-field-head">
        <span>{props.label}</span>
        {props.mixed && !props.narrow && <span class="tag-field-badge">multiple values</span>}
      </div>
      {/* Same clear-on-hover pattern as the top bar's search field (see
              .topbar-search-clear) — rendered once there's text, and
              `position: relative` on the wrapper is what lets it sit inside the
              box rather than beside it. A multiline field pins it to the
              top-right corner instead of vertical-centering it, since a
              textarea's box grows taller than the button.

              A "mixed" field shows this too even though its `value` is blank
              ("mixed" leaves the box empty on purpose, see the file header
              comment) — the field isn't actually empty, the selection just
              disagrees on what it holds, and clearing it is exactly how you'd
              resolve that disagreement by wiping the tag everywhere. */}
      <div class="tag-field-input-wrap">
        {props.multiline ? (
          <textarea
            ref={(element) => {
              textareaRef.current = element;
            }}
            rows={2}
            value={props.value}
            placeholder={placeholder()}
            onInput={(ev) => props.onChange(ev.target.value)}
          />
        ) : (
          <input
            ref={(element) => {
              inputRef.current = element;
            }}
            type="text"
            inputMode={props.numeric ? "numeric" : undefined}
            value={props.value}
            placeholder={placeholder()}
            onInput={(ev) => props.onChange(ev.target.value)}
          />
        )}
        {(props.value || props.mixed) && (
          <IconButton
            icon={<X size={12} strokeWidth={2} />}
            title="Clear"
            variant="close"
            class={props.multiline ? "tag-field-clear tag-field-clear-top" : "tag-field-clear"}
            onClick={clearAndFocus}
          />
        )}
      </div>
    </div>
  );
}
export interface TagFractionFieldProps {
  label: string;
  /// The numerator (track number, disc number).
  main: TagFieldValue;
  /// The denominator (track total, disc total).
  total: TagFieldValue;
  onMainChange: (value: string) => void;
  onTotalChange: (value: string) => void;
}
/// "3 / 12" style pair — one label over two numeric boxes.
export function TagFractionField(props: TagFractionFieldProps) {
  return (
    <div class="tag-field tag-field-narrow">
      <div class="tag-field-head">
        <span>{props.label}</span>
      </div>
      <div class="tag-field-pair">
        <input
          type="text"
          inputMode="numeric"
          value={props.main.value}
          placeholder={props.main.mixed ? "≠" : ""}
          onInput={(ev) => props.onMainChange(ev.target.value)}
        />
        <span class="tag-field-sep">/</span>
        <input
          type="text"
          inputMode="numeric"
          value={props.total.value}
          placeholder={props.total.mixed ? "≠" : ""}
          onInput={(ev) => props.onTotalChange(ev.target.value)}
        />
      </div>
    </div>
  );
}
