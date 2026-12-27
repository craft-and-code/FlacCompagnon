import { type EqualizerAudio } from "./equalizer-view";
import { EqualizerPoints } from "./EqualizerPoints";
import { plotPosition, pointerPosition } from "./equalizer-geometry";
import { For, Show } from "solid-js";
import type { EqView } from "./equalizer-editor";
/** Only plot coordinates live here; every gain value comes from the actual Rust coefficients. */
export function EqualizerCurve(props: {
  view: EqView;
  audio?: EqualizerAudio | undefined;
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
  const settings = () => (props.channel === 1 ? props.view.equalizer.right! : props.view.equalizer);
  const points = (values: number[]) =>
    values
      .map(
        (db, i) =>
          `${plotPosition(i / (values.length - 1), 0).x},${plotPosition(0, (24 - Math.max(-24, Math.min(24, db))) / 48).y}`,
      )
      .join(" ");
  return (
    <figure class="equalizer-curve">
      <div class="equalizer-plot">
        <svg
          viewBox="0 0 800 220"
          role={props.controls ? "group" : "img"}
          aria-label={props.label("Frequency response")}
          onDblClick={(event) => {
            if (
              !props.controls ||
              props.controls.disabled ||
              settings().mode !== "parametric" ||
              (event.target as Element).closest(".equalizer-point,.equalizer-q-width")
            )
              return;
            const p = pointerPosition(event.currentTarget, event.clientX, event.clientY);
            if (p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
              props.controls.key({ action: "equalizer_add", channel: props.channel, ...p });
          }}
        >
          <title>{props.label("Frequency response")}</title>
          <For
            each={[50, 200, 1000, 5000, 10000].filter(
              (hz) => hz < (props.view.response.frequencies_hz.at(-1) ?? 0) * 0.8,
            )}
          >
            {(hz) => {
              const x = () =>
                plotPosition(
                  Math.log(hz / (props.view.response.frequencies_hz[0] ?? 10)) /
                    Math.log(
                      (props.view.response.frequencies_hz.at(-1) ?? 24000) /
                        (props.view.response.frequencies_hz[0] ?? 10),
                    ),
                  0,
                ).x;
              return (
                <>
                  <line x1={x()} x2={x()} y1="30" y2="190" class="equalizer-grid" />
                  <text x={x()} y="214" text-anchor="middle">
                    {hz >= 1000 ? `${hz / 1000}k` : hz}
                  </text>
                </>
              );
            }}
          </For>
          <For each={[30, 50, 70, 90, 110, 130, 150, 170, 190]}>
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
          <text x="770" y="214" text-anchor="end">
            {Math.round(
              props.view.response.frequencies_hz[props.view.response.frequencies_hz.length - 1] ??
                0,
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
          <polyline
            class="equalizer-control-line"
            aria-label={props.label("Control points")}
            points={points(props.view.response.channels[props.channel]!.sum_db)}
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
      </div>
      <figcaption>
        {props.label("Theoretical response at")} {props.view.response.sample_rate} Hz ·{" "}
        {props.label("Left / right, display ±24 dB")}
        <Show when={props.controls && settings().mode === "parametric"}>
          {" · "}
          {props.label("Double-click the curve to add a band")}
          <button
            type="button"
            disabled={
              props.controls?.disabled || settings().band_count >= props.view.limits.band_count[1]
            }
            onClick={() =>
              props.controls?.key({
                action: "equalizer_add",
                channel: props.channel,
                x: 0.5,
                y: 0.5,
              })
            }
          >
            {props.label("Add band")}
          </button>
        </Show>
      </figcaption>
    </figure>
  );
}
