import { EqualizerPoints } from "./EqualizerPoints";
import { plotPosition } from "./equalizer-geometry";
import { For, Show } from "solid-js";
import type { EqView } from "./equalizer-editor";
/** Only plot coordinates live here; every gain value comes from the actual Rust coefficients. */
export function EqualizerCurve(props: {
  view: EqView;
  channel: number;
  label: (key: string) => string;
  controls?:
    | {
        disabled: boolean;
        begin: () => number | null;
        point: (id: number, request: Record<string, unknown>) => void;
        end: (id: number, cancel: boolean) => void;
        key: (request: Record<string, unknown>) => void;
      }
    | undefined;
}) {
  const points = (values: number[]) =>
    values
      .map(
        (db, i) =>
          `${plotPosition(i / (values.length - 1), 0).x},${plotPosition(0, (24 - Math.max(-24, Math.min(24, db))) / 48).y}`,
      )
      .join(" ");
  return (
    <figure class="equalizer-curve">
      <svg
        viewBox="0 0 800 220"
        role={props.controls ? "group" : "img"}
        aria-label={props.label("Frequency response")}
      >
        <title>{props.label("Frequency response")}</title>
        <For each={[30, 110, 190]}>
          {(y) => <line x1="30" y1={y} x2="770" y2={y} class="equalizer-grid" />}
        </For>
        <text x="0" y="34">
          +24
        </text>
        <text x="12" y="114">
          0
        </text>
        <text x="0" y="194">
          −24
        </text>
        <text x="30" y="214">
          10 Hz
        </text>
        <text x="705" y="214">
          {Math.round(
            props.view.response.frequencies_hz[props.view.response.frequencies_hz.length - 1] ?? 0,
          )}{" "}
          Hz
        </text>
        <For each={props.view.response.channels[props.channel]!.bands_db}>
          {(values) => <polyline points={points(values)} class="equalizer-band-curve" />}
        </For>
        <polyline
          points={points(props.view.response.channels[0]!.sum_db)}
          class="equalizer-left-curve"
        />
        <polyline
          points={points(props.view.response.channels[1]!.sum_db)}
          class="equalizer-right-curve"
        />
        <Show when={props.controls}>
          {(controls) => (
            <EqualizerPoints
              view={props.view}
              channel={props.channel}
              label={props.label}
              {...controls()}
            />
          )}
        </Show>
      </svg>
      <figcaption>
        {props.label("Theoretical response at")} {props.view.response.sample_rate} Hz ·{" "}
        {props.label("Left / right, display ±24 dB")}
      </figcaption>
    </figure>
  );
}
