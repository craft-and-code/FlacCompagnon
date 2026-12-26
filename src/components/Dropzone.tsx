// The empty-state targets. The drop itself is handled at app level by Tauri's
// native window event (the webview's own HTML5 drag-and-drop is disabled when
// `dragDropEnabled` is on), so this renders the invitation, the highlight the
// app-level handler asks for, and a click target for the native picker: an
// empty window that ignores a click reads as broken to anyone who does not
// think of dragging.
import { ArrowDownToLine, AudioLines, Download, FolderOpen } from "lucide-solid";
import { createSignal, createUniqueId, onCleanup, onMount, Show, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import "./Dropzone.css";
import { dropZone } from "./dropZones";

const targets = {
  list: {
    icon: Download,
    title: "Analyze files or folders",
    instruction: "Drop a folder or audio files here, or click to choose folders.",
  },
  preview: {
    icon: AudioLines,
    title: "Preview one file",
    instruction: "Drop an audio file here, or click to choose one.",
  },
  tags: {
    icon: FolderOpen,
    title: "Open without analysis",
    instruction: "Drop or choose files or a folder for tagging or conversion.",
  },
};

export interface DropzoneProps {
  kind: keyof typeof targets;
  dragOver: boolean;
  onPick: () => void;
  /// Buttons pinned to the bottom-left corner of the target.
  actions?: JSX.Element;
}
export function Dropzone(props: DropzoneProps) {
  const target = () => targets[props.kind];
  const instructionId = createUniqueId();
  const [dashLength, setDashLength] = createSignal(6);
  let outline!: SVGRectElement;

  onMount(() => {
    const border = outline.ownerSVGElement;
    if (!border) return;
    const observer = new ResizeObserver(() => {
      const perimeter = outline.getTotalLength();
      if (perimeter <= 0) return;
      // Fit whole dash/gap pairs so the pattern closes without a seam, while
      // keeping the same density on the differently sized targets.
      const pairs = Math.max(1, Math.round(perimeter / 12));
      setDashLength(perimeter / (pairs * 2));
    });
    observer.observe(border);
    onCleanup(() => observer.disconnect());
  });

  return (
    // The frame, not the button, is the drop target: buttons cannot nest, so
    // the actions sit beside the click target and must still accept a drop.
    <div class="dropzone-frame" {...dropZone(props.kind)}>
      <button
        type="button"
        class="dropzone"
        classList={{ "drag-over": props.dragOver }}
        aria-label={target().title}
        aria-describedby={instructionId}
        onClick={props.onPick}
      >
        <svg class="dropzone-outline" aria-hidden="true">
          <rect ref={outline} x="1" y="1" stroke-dasharray={String(dashLength())} />
        </svg>
        <span class="dropzone-inner">
          {/* Swapping the icon on hover, not just recolouring the box: the
              arrow-into-line reads as "release here", which is the thing the
              user is deciding at that moment. */}
          <span class="drop-icon" aria-hidden="true">
            <Dynamic component={props.dragOver ? ArrowDownToLine : target().icon} />
          </span>
          <span class="dropzone-copy">
            <strong>{target().title}</strong>
          </span>
          <span class="dropzone-copy" id={instructionId}>
            {target().instruction}
          </span>
          <Show when={props.kind !== "tags"}>
            <span class="dropzone-copy muted">
              {props.kind === "list" ? (
                <>
                  You can also drop a saved <code>.json</code> report to reopen it.
                </>
              ) : (
                "See its spectrogram without running analysis or adding it to the list."
              )}
            </span>
          </Show>
        </span>
      </button>
      <Show when={props.actions}>
        <div class="dropzone-actions">{props.actions}</div>
      </Show>
    </div>
  );
}
