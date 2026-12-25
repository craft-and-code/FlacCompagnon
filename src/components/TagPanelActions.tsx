import { Button } from "@phemios/ui";

export interface TagPanelActionsProps {
  /// The read-only view has nothing to save.
  hidden: boolean;
  canReset: boolean;
  canSave: boolean;
  saveLabel?: string;
  onReset: () => void;
  onSave: () => void;
}

/** The tag panel's bottom strip: discard or write the staged edits. */
export function TagPanelActions(props: TagPanelActionsProps) {
  return (
    <div class="tag-panel-actions" hidden={props.hidden}>
      <Button class="btn btn-ghost" disabled={!props.canReset} onClick={props.onReset} tone="ghost">
        Reset
      </Button>
      <Button class="btn" disabled={!props.canSave} onClick={props.onSave} tone="primary">
        {props.saveLabel ?? "Save"}
      </Button>
    </div>
  );
}
