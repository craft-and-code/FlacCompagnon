import { Button } from "@phemios/ui";
import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import type { TagPanelMode } from "./useTagPanelMode";

export interface TagPanelHeadProps {
  mode: TagPanelMode;
  /// Unsaved edits keep the panel in Edit, so switching can never hide them.
  dirty: boolean;
  onModeChange: (mode: TagPanelMode) => void;
  onClose: () => void;
}

/** The tag panel's title strip: the View/Edit switch and the close button. */
export function TagPanelHead(props: TagPanelHeadProps) {
  return (
    <div class="tag-panel-head">
      <h2>Tags</h2>
      <div class="tag-panel-mode" role="group" aria-label="Tag panel mode">
        <Button
          aria-pressed={props.mode === "view"}
          disabled={props.mode === "edit" && props.dirty}
          title={
            props.mode === "edit" && props.dirty
              ? "Save or reset your changes first"
              : "Show tags without editing them"
          }
          onClick={() => props.onModeChange("view")}
        >
          View
        </Button>
        <Button aria-pressed={props.mode === "edit"} onClick={() => props.onModeChange("edit")}>
          Edit
        </Button>
      </div>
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
