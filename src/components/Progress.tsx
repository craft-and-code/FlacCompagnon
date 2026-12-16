// Progress bar for analysis and spectrogram rendering, plus the overlay that
// refuses drops while one is running.
import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import "./Progress.css";
export interface ProgressProps {
  label: string;
  /// 0–100 while counting files, null when the remaining work has no count.
  percent: number | null;
  onCancel?: () => void;
  cancelDisabled: boolean;
  measuringAlbum?: boolean;
}
export function Progress(props: ProgressProps) {
  return (
    <section class="progress">
      <div class="progress-label">
        {props.percent === null && !props.measuringAlbum && <span class="spinner" aria-hidden="true" />}
        <span id="progress-text" aria-live={props.measuringAlbum ? "polite" : undefined}>
          {props.label}
        </span>
        {props.onCancel && (
          props.measuringAlbum ? (
            <button
              type="button"
              class="link-btn progress-skip-album"
              disabled={props.cancelDisabled}
              onClick={() => props.onCancel?.()}
            >
              Skip album loudness
            </button>
          ) : (
            <IconButton
              icon={<X size={14} strokeWidth={1.8} />}
              title="Cancel"
              variant="close"
              disabled={props.cancelDisabled}
              onClick={() => props.onCancel?.()}
            />
          )
        )}
      </div>
      {props.percent !== null && (
        <div class="progress-track">
          <div class="progress-bar" style={{ width: `${props.percent}%` }} />
        </div>
      )}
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
