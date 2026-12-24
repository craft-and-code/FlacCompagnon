import { Undo2 } from "lucide-solid";
import { IconButton } from "./IconButton";
import { Show } from "solid-js";
import type { TagSet } from "../types";
import { InlineCellEditor } from "./InlineCellEditor";
import {
  compilationChoices,
  tagTableValue,
  type TagTableColumn,
  type TagTableField,
} from "./tagTableColumns";
import type { useTagTable } from "./useTagTable";
import "./TagTableCell.css";

interface Props {
  column: TagTableColumn;
  field: TagTableField;
  path: string;
  tags: TagSet | null | undefined;
  available: boolean;
  editor: ReturnType<typeof useTagTable>;
}

export function TagTableCell(props: Props) {
  const editing = () => {
    const cell = props.editor.editing();
    return cell?.path === props.path && cell.field === props.field;
  };
  const original = () => tagTableValue(props.tags, props.field) ?? "";
  const pending = () => props.editor.draft(props.path)?.fields.get(props.field);
  const changed = () => pending() !== undefined;
  const value = () => pending() ?? original();
  return (
    <td
      class="tag-table-cell"
      classList={{
        "inline-cell-editing": editing(),
        "tag-table-cell-changed": changed(),
        "c-muted": !value(),
      }}
      data-tag-field={props.available ? props.field : undefined}
      title={
        editing()
          ? undefined
          : changed()
            ? `Original: ${original() || "—"}`
            : props.tags === null
              ? "Tags unavailable"
              : value() || undefined
      }
    >
      <Show
        when={props.available || editing()}
        fallback={<span class="inline-cell-label">{value() || "—"}</span>}
      >
        <button
          type="button"
          class="tag-table-value inline-cell-label"
          tabIndex={editing() ? -1 : 0}
          aria-label={`Edit ${props.column.label}: ${value() || "empty"}${changed() ? " (unsaved)" : ""}`}
          onClick={(event) => {
            if (event.detail !== 0) return;
            event.stopPropagation();
            props.editor.start(props.path, props.field);
          }}
        >
          {value() || "—"}
        </button>
      </Show>
      <Show when={changed() && !editing()}>
        <IconButton
          class="tag-table-restore"
          icon={<Undo2 size={14} aria-hidden="true" />}
          title={`Restore ${props.column.label}`}
          disabled={props.editor.saving()}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            props.editor.restore(props.path, props.field);
          }}
        />
      </Show>
      <Show when={editing()}>
        <InlineCellEditor
          value={value()}
          label={props.column.label}
          busy={props.editor.saving()}
          inputMode={props.column.numeric ? "numeric" : undefined}
          multiline={props.column.multiline}
          choices={props.field === "compilation" ? compilationChoices : undefined}
          onCancel={props.editor.cancel}
          stageOnBlur
          onSubmit={(value) => props.editor.stage(props.path, props.field, value)}
        />
      </Show>
    </td>
  );
}
