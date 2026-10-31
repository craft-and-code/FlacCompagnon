import { For } from "solid-js";
import type { ImpulseView as View } from "./effects-view";
import { formatEqualizerNumber as number } from "./equalizer-view";
/** Coordinates only: every adapted tap, envelope extremum and dB response comes from Aède. */
export function ImpulseView(props: { value: View; label: (s: string) => string }) {
  const scale = () =>
    Math.max(1e-12, ...props.value.envelope.flatMap((b) => [...b[2], ...b[3]]).map(Math.abs));
  const limits = () => [
    Math.min(-24, ...props.value.magnitude_db.flat()),
    Math.max(6, ...props.value.magnitude_db.flat()),
  ];
  const path = (channel: number) =>
    props.value.magnitude_db[channel]!.map(
      (db, i) =>
        `${i ? "L" : "M"}${(i * 640) / (props.value.frequencies_hz.length - 1)},${140 - ((db - limits()[0]!) / (limits()[1]! - limits()[0]!)) * 140}`,
    ).join(" ");
  return (
    <div class="impulse-inspection">
      <p>
        {props.label("Source IR")}: {props.value.source_rate} Hz · {props.value.source_channels} ch
        · {props.value.source_frames} {props.label("frames")}
      </p>
      <p>
        {props.label("Prepared IR")}: {props.value.output_rate} Hz · {props.value.output_frames}{" "}
        {props.label("frames")}
      </p>
      <p>
        {props.label("Rate-adaptation delay")}: {number(props.value.adaptation_delay_ms)} ms ·{" "}
        {props.label("Leading silence L/R")}: {props.value.leading_silence_frames.join(" / ")}{" "}
        {props.label("frames")}
      </p>
      <p>{props.label("Impulse envelope")}</p>
      <svg viewBox="0 0 640 140" role="img" aria-label={props.label("Impulse envelope")}>
        <line x1="0" x2="640" y1="70" y2="70" class="dsp-grid" />
        <For each={[0, 1]}>
          {(ch) => (
            <g class={ch ? "dsp-right" : "dsp-left"}>
              <For each={props.value.envelope}>
                {(bin) => (
                  <line
                    x1={((bin[0] + bin[1]) * 320) / props.value.output_frames}
                    x2={((bin[0] + bin[1]) * 320) / props.value.output_frames}
                    y1={70 - (bin[2][ch]! / scale()) * 65}
                    y2={70 - (bin[3][ch]! / scale()) * 65}
                  />
                )}
              </For>
            </g>
          )}
        </For>
      </svg>
      <p>
        ±{number(scale())} · 0–{props.value.output_frames} {props.label("frames")}
      </p>
      <p>{props.label("Prepared frequency response")}</p>
      <svg viewBox="0 0 640 140" role="img" aria-label={props.label("Prepared frequency response")}>
        <For each={[0, 1]}>
          {(ch) => <path d={path(ch)} class={ch ? "dsp-right" : "dsp-left"} />}
        </For>
      </svg>
      <p>
        {number(limits()[0]!)}–{number(limits()[1]!)} dB · {number(props.value.frequencies_hz[0]!)}–
        {number(props.value.frequencies_hz[props.value.frequencies_hz.length - 1]!)} Hz ·{" "}
        {props.label("Logarithmic frequency; left green, right blue.")}
      </p>
    </div>
  );
}
