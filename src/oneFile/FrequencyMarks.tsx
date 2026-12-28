import { For, Show, type JSX } from "solid-js";
import { FrequencyGuides } from "../inspection/FrequencyGuides";
import { guidesFor, scaleFor } from "./frequencyGuides";
import "./FrequencyMarks.css";

/** A spectrogram plot with its kHz scale on the right and, on request,
 * dashed guides at the frequencies where lossy encoders usually cut. */
export function FrequencyMarks(props: {
  rate: number;
  log: boolean;
  guides: boolean;
  compact?: boolean;
  children: JSX.Element;
}) {
  const ticks = () => scaleFor(props.rate, props.log, props.compact);
  const guides = () => (props.guides ? guidesFor(props.rate, props.log) : []);
  const marked = (hz: number) => guides().some((g) => g.hz === hz);
  return (
    <div class="freq-marks" classList={{ "freq-compact": props.compact }}>
      <div class="freq-marks-plot">
        {props.children}
        <FrequencyGuides marks={guides()} edgeLabels />
      </div>
      <Show when={props.rate > 0}>
        <div
          class="freq-scale"
          role="img"
          aria-label={`Frequency scale, 0 to ${props.rate / 2000} kHz`}
        >
          <For each={ticks()}>
            {(t) => (
              <span
                class={marked(t.hz) ? "freq-tick marked" : "freq-tick"}
                style={{ top: `${t.top * 100}%` }}
              >
                {t.label}{props.compact && t.hz === 0 ? " kHz" : ""}
              </span>
            )}
          </For>
          <Show when={!props.compact}><span class="freq-unit">kHz</span></Show>
        </div>
      </Show>
    </div>
  );
}
