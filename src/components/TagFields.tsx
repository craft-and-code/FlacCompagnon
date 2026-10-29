import { Button } from "@phemios/ui";
// The tag panel's editable fields, rendered from `TAG_LAYOUT` rather than
// from hand-written markup — adding a tag is a one-line change there.
import { Search } from "lucide-solid";
import type { TagFieldValue } from "./TagField";
import { TagField, TagFractionField } from "./TagField";
import "./TagFields.css";
import { TAG_LAYOUT, type TagTextField } from "./tagLayout";
export interface TagFieldsProps {
  values: Record<TagTextField, TagFieldValue>;
  onFieldChange: (field: TagTextField, value: string) => void;
  /// `null` = the selection disagrees, shown as an indeterminate checkbox.
  compilation: boolean | null;
  onCompilationChange: (checked: boolean) => void;
  extendedCount: number;
  onOpenExtended: () => void;
  onOpenLookup: () => void;
}
export function TagFields(props: TagFieldsProps) {
  return (
    <div class="tag-fields">
      {TAG_LAYOUT.map((entry) => {
        if (entry.kind === "text") {
          return (
            <TagField
              label={entry.label}
              multiline={entry.multiline}
              {...props.values[entry.field]}
              onChange={(v) => props.onFieldChange(entry.field, v)}
            />
          );
        }
        if (entry.kind === "narrow-row") {
          return (
            <div class="tag-field-row">
              {entry.items.map((item) => (
                <TagField
                  label={item.label}
                  numeric={item.numeric}
                  narrow
                  {...props.values[item.field]}
                  onChange={(v) => props.onFieldChange(item.field, v)}
                />
              ))}
            </div>
          );
        }
        return (
          <div class="tag-field-row">
            {entry.items.map((item) => (
              <TagFractionField
                label={item.label}
                main={props.values[item.field]}
                total={props.values[item.totalField]}
                onMainChange={(v) => props.onFieldChange(item.field, v)}
                onTotalChange={(v) => props.onFieldChange(item.totalField, v)}
              />
            ))}
          </div>
        );
      })}

      <label class="tag-field-checkbox">
        <input
          type="checkbox"
          checked={props.compilation === true}
          prop:indeterminate={props.compilation === null}
          onInput={(ev) => props.onCompilationChange(ev.target.checked)}
        />
        <span>Compilation</span>
      </label>

      {props.extendedCount > 0 && (
        <button class="link-btn" type="button" onClick={props.onOpenExtended}>
          Extended tags <span class="link-btn-count">({props.extendedCount})</span>
        </button>
      )}

      <Button
        class="btn btn-secondary tag-lookup-btn"
        type="button"
        onClick={props.onOpenLookup}
        tone="secondary"
      >
        <Search class="tag-lookup-icon" size={15} strokeWidth={1.7} />
        Search online…
      </Button>
    </div>
  );
}
