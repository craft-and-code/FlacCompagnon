import { Button } from "@phemios/ui";
// Generic yes/no confirmation pop-in.
//
// Used for anything destructive or data-losing enough to deserve a
// deliberate second click rather than firing on the first one: deleting a
// cover, discarding unsaved tag edits by switching the selection.
import "./ConfirmDialog.css";
import { Modal } from "./Modal";
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  /// Renders the confirm button in the destructive (red) style instead of
  /// the default accent one — set for anything that can't be undone.
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <Modal
      open={props.open}
      onClose={props.onCancel}
      innerClassName="modal-card confirm-dialog-inner"
      title={props.title}
    >
      <p class="confirm-dialog-message">{props.message}</p>
      <div class="confirm-dialog-actions">
        <Button class="btn btn-ghost" type="button" onClick={props.onCancel} tone="ghost">
          Cancel
        </Button>
        <Button
          class="btn"
          tone={props.danger ? "danger" : "primary"}
          type="button"
          onClick={props.onConfirm}
        >
          {props.confirmLabel ?? "Confirm"}
        </Button>
      </div>
    </Modal>
  );
}
