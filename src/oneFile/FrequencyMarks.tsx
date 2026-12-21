import { For, Show, type JSX } from "solid-js";
import { guidesFor, scaleFor } from "./frequencyGuides";
import "./FrequencyMarks.css";

/** A spectrogram plot with its kHz scale on the right and, on request,
 * dashed guides at the frequencies where lossy encoders usually cut. */
export function FrequencyMarks(props: {
  rate: number;
  log: boolean;
  guides: boolean;
  children: JSX.Element;
}) {
  const ticks = () => scaleFor(props.rate, props.log);
  const guides = () => (props.guides ? guidesFor(props.rate, props.log) : []);
  const marked = (hz: number) => guides().some((g) => g.hz === hz);
  return (
    <div class="freq-marks">
      <div class="freq-marks-plot">
        {props.children}
        <For each={guides()}>
          {(g) => (
            <div class="freq-guide" style={{ top: `${g.top * 100}%` }} aria-hidden="true">
              <span>{g.label}</span>
            </div>
          )}
        </For>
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
                {t.label}
              </span>
            )}
          </For>
          <span class="freq-unit">kHz</span>
        </div>
      </Show>
    </div>
  );
}
