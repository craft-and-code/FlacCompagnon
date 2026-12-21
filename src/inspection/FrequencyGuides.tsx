import { For } from "solid-js";
import type { FrequencyMark } from "./frequencyGuideMarks";
import "./FrequencyGuides.css";

export function FrequencyGuides(props: { marks: readonly FrequencyMark[]; edgeLabels?: boolean }) {
  return (
    <div
      class="frequency-guides"
      classList={{ "frequency-guides-edge": props.edgeLabels }}
      aria-hidden="true"
    >
      <For each={props.marks}>
        {(mark, index) => (
          <div
            class="frequency-guide"
            style={{ "--guide-top": `${100 * mark.top}%`, "--guide-index": index() }}
          >
            <span>{mark.label}</span>
          </div>
        )}
      </For>
    </div>
  );
}
