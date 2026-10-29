import { Button } from "@phemios/ui";
import { createSignal } from "solid-js";
// Playlist format chooser, shown before the native save dialog: the OS dialog
// can't host the Simple/Extended choice itself, so it's asked here first.
import type { PlaylistFormat } from "../types";
import { Modal } from "./Modal";
import "./PlaylistFormatModal.css";
export interface PlaylistFormatModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (format: PlaylistFormat) => void;
}
const OPTIONS: {
  value: PlaylistFormat;
  label: string;
  hint: string;
}[] = [
  {
    value: "Extended",
    label: "Extended M3U",
    hint: "Includes track titles and durations — recommended.",
  },
  {
    value: "Simple",
    label: "Simple M3U",
    hint: "File paths only — understood by every player.",
  },
];
export function PlaylistFormatModal(props: PlaylistFormatModalProps) {
  const [format, setFormat] = createSignal<PlaylistFormat>("Extended");
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      innerClassName="modal-card playlist-format-inner"
      title="Export playlist"
    >
      <div class="playlist-format-options">
        {OPTIONS.map((opt) => (
          <label
            class={
              format() === opt.value ? "playlist-format-option selected" : "playlist-format-option"
            }
          >
            <input
              type="radio"
              name="playlist-format"
              value={opt.value}
              checked={format() === opt.value}
              onInput={() => setFormat(opt.value)}
            />
            <span>
              <strong>{opt.label}</strong>
              <small class="muted">{opt.hint}</small>
            </span>
          </label>
        ))}
      </div>
      <div class="playlist-format-actions">
        <Button class="btn btn-ghost" type="button" onClick={props.onClose} tone="ghost">
          Cancel
        </Button>
        <Button class="btn" type="button" onClick={() => props.onConfirm(format())} tone="primary">
          Export…
        </Button>
      </div>
    </Modal>
  );
}
