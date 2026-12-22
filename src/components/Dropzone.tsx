// The empty-state targets. The drop itself is handled at app level by Tauri's
// native window event (the webview's own HTML5 drag-and-drop is disabled when
// `dragDropEnabled` is on), so this renders the invitation, the highlight the
// app-level handler asks for, and a click target for the native picker: an
// empty window that ignores a click reads as broken to anyone who does not
// think of dragging.
import { ArrowDownToLine, AudioLines, Download } from "lucide-solid";
import { createUniqueId } from "solid-js";
import { Dynamic } from "solid-js/web";
import "./Dropzone.css";
import { dropZone } from "./dropZones";

const targets = {
  list: {
    icon: Download,
    title: "Analyze files or folders",
    instruction: "Drop a folder or audio files here, or click to choose a folder.",
  },
  preview: {
    icon: AudioLines,
    title: "Preview one file",
    instruction: "Drop an audio file here, or click to choose one.",
  },
};

export interface DropzoneProps {
  kind: keyof typeof targets;
  dragOver: boolean;
  onPick: () => void;
}
export function Dropzone(props: DropzoneProps) {
  const target = () => targets[props.kind];
  const instructionId = createUniqueId();
  return (
    <button
      type="button"
      class="dropzone"
      classList={{ "drag-over": props.dragOver }}
      {...dropZone(props.kind)}
      aria-label={target().title}
      aria-describedby={instructionId}
      onClick={props.onPick}
    >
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
        <span class="dropzone-copy muted">
          {props.kind === "list" ? (
            <>
              You can also drop a saved <code>.json</code> report to reopen it.
            </>
          ) : (
            "See its spectrogram without running analysis or adding it to the list."
          )}
        </span>
      </span>
    </button>
  );
}
