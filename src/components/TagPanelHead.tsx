import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import type { TagPanelMode } from "./useTagPanelMode";
import "./TagPanelHead.css";

const switchAttribute = { "attr:switch": "" };

export interface TagPanelHeadProps {
  mode: TagPanelMode;
  /// Unsaved edits keep the panel in Edit, so switching can never hide them.
  dirty: boolean;
  onModeChange: (mode: TagPanelMode) => void;
  onClose: () => void;
}

/** The tag panel's title strip: the View/Edit switch and the close button. */
export function TagPanelHead(props: TagPanelHeadProps) {
  const editing = () => props.mode === "edit";
  const locked = () => editing() && props.dirty;
  const nativeSwitch =
    typeof HTMLInputElement !== "undefined" && "switch" in HTMLInputElement.prototype;
  return (
    <div class="tag-panel-head">
      <h2>Tags</h2>
      <label
        class="tag-panel-mode"
        title={locked() ? "Save or reset your changes first" : undefined}
      >
        <span aria-hidden="true" classList={{ "tag-panel-mode-current": !editing() }}>
          View
        </span>
        <input
          type="checkbox"
          {...switchAttribute}
          role="switch"
          aria-label="Edit tags"
          classList={{ "tag-panel-mode-fallback": !nativeSwitch }}
          checked={editing()}
          disabled={locked()}
          onChange={(event) => props.onModeChange(event.currentTarget.checked ? "edit" : "view")}
        />
        <span aria-hidden="true" classList={{ "tag-panel-mode-current": editing() }}>
          Edit
        </span>
      </label>
      {/* The selected-track count used to live here as text ("N tracks"),
          but ResultsSummary now shows "N selected" above the table, so
          repeating it here was a duplicate. */}
      <IconButton
        icon={<X size={14} strokeWidth={1.8} />}
        title="Hide the tag panel"
        variant="close"
        class="tag-panel-close"
        onClick={props.onClose}
      />
    </div>
  );
}
