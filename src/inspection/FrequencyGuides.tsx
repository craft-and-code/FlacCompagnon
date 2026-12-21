import { For, Show } from "solid-js";
import { hz, position, type Band } from "./geometry";
import "./FrequencyGuides.css";

// Match the rounded frequency landmarks in the one-file spectrogram (#28).
const frequencies = [16_000, 20_000, 22_000];

export function FrequencyGuides(props: { band: Band; log: boolean }) {
  return (
    <div class="frequency-guides" aria-hidden="true">
      <For each={frequencies}>
        {(frequency, index) => (
          <Show when={frequency > props.band.low && frequency < props.band.high}>
            <div
              class="frequency-guide"
              style={{
                "--guide-top": `${100 * position(frequency, props.band, props.log)}%`,
                "--guide-index": index(),
              }}
            >
              <span>{hz(frequency)}</span>
            </div>
          </Show>
        )}
      </For>
    </div>
  );
}
