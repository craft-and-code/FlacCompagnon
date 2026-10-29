// Progress bar for analysis and spectrogram rendering, plus the overlay that
// refuses drops while one is running.
import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import "./Progress.css";
export interface ProgressProps {
  label: string;
  /// 0-100. Stays at 0 until the backend reports its first file.
  percent: number;
  onCancel: () => void;
  cancelDisabled: boolean;
}
export function Progress(props: ProgressProps) {
  return (
    <section class="progress">
      <div class="progress-label">
        <span id="progress-text">{props.label}</span>
        <IconButton
          icon={<X size={14} strokeWidth={1.8} />}
          title="Cancel"
          variant="close"
          disabled={props.cancelDisabled}
          onClick={props.onCancel}
        />
      </div>
      <div class="progress-track">
        <div class="progress-bar" style={{ width: `${props.percent}%` }} />
      </div>
    </section>
  );
}
/// Shown instead of the drop highlight when files are dragged over the window
/// while a batch (analysis or conversion) is running — dropping is refused,
/// and silently ignoring it would look like a bug.
export function DropGuard(props: { message?: string }) {
  return (
    <div class="drop-guard">
      <div class="drop-guard-box">
        <span class="spinner" />
        <p>{props.message ?? "Analysis in progress — please wait before dropping files"}</p>
      </div>
    </div>
  );
}
