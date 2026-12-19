// The empty-state screen. The drop itself is handled at app level by Tauri's
// native window event (the webview's own HTML5 drag-and-drop is disabled when
// `dragDropEnabled` is on), so this renders the invitation, the highlight the
// app-level handler asks for, and a click target for the folder picker: an
// empty window that ignores a click reads as broken to anyone who does not
// think of dragging.
import { ArrowDownToLine, Download } from "lucide-solid";
import "./Dropzone.css";
import { dropZone } from "./dropZones";
export interface DropzoneProps {
  dragOver: boolean;
  onPick: () => void;
}
export function Dropzone(props: DropzoneProps) {
  return (
    // This box *is* the list while the list is empty, so it claims the same
    // drop zone the results table claims once there's something in it.
    <section
      class={props.dragOver ? "dropzone drag-over" : "dropzone"}
      {...dropZone("list")}
      role="button"
      tabIndex={0}
      aria-label="Choose a folder to analyze"
      onClick={() => props.onPick()}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        props.onPick();
      }}
    >
      <div class="dropzone-inner">
        {/* Swapping the icon on hover, not just recolouring the box: the
            arrow-into-line reads as "release here", which is the thing the
            user is deciding at that moment. */}
        <div class="drop-icon">{props.dragOver ? <ArrowDownToLine /> : <Download />}</div>
        <p>
          <strong>Drop a folder or audio files here</strong>
        </p>
        <p>or click to choose a folder</p>
        <p class="muted">
          Drop more anytime to add them to this list — files already in it are skipped, and dropping
          outside it does nothing. The trash button removes selected tracks, or clears the list when
          nothing is selected. Analyzing a file never modifies it — nothing on disk changes unless
          you explicitly edit tags or cover art, rename or renumber tracks, save a report, export a
          playlist, or generate spectrograms. You can also drop a previously-saved{" "}
          <code>.json</code> report here to reload it without re-analyzing.
        </p>
      </div>
    </section>
  );
}
