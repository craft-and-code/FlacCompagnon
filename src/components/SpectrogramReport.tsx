import { For, Show } from "solid-js";
import { Modal } from "./Modal";
import "./SpectrogramReport.css";

export function SpectrogramReport(props: {
  message: string;
  errors: string[];
  directories: string[];
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onClose={props.onClose}
      title="Spectrogram results"
      innerClassName="modal-card spectrogram-report"
    >
      <p class="spectrogram-report-summary">{props.message}</p>
      <div class="spectrogram-report-details">
        <ul aria-label="Spectrogram errors">
          <For each={props.errors}>{(error) => <li>{error}</li>}</For>
        </ul>
        <Show when={props.directories.length > 0}>
          <h4>PNG output folders</h4>
          <ul>
            <For each={props.directories}>{(directory) => <li>{directory}</li>}</For>
          </ul>
        </Show>
      </div>
    </Modal>
  );
}
