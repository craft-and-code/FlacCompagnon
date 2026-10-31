import { For, Show } from "solid-js";
import type { EffectsView } from "./effects-view";
export function RenderSettings(props: {
  view: EffectsView;
  disabled: boolean;
  label: (s: string) => string;
  operate: (v: Record<string, unknown>) => void;
}) {
  const patch = (settings: Record<string, unknown>) =>
    props.operate({ action: "render_patch", settings });
  return (
    <Show when={props.view.render && props.view.render_limits && props.view.normalization_modes}>
      <fieldset disabled={props.disabled}>
        <legend>{props.label("Playback and normalization")}</legend>
        <label>
          {props.label("Normalization")}{" "}
          <select
            aria-label={props.label("Normalization")}
            value={props.view.normalize}
            onChange={(e) => patch({ normalize: e.currentTarget.value })}
          >
            <For each={props.view.normalization_modes}>
              {(m) => <option value={m}>{props.label(m)}</option>}
            </For>
          </select>
        </label>
        <label>
          {props.label("Loudness target (LUFS)")}{" "}
          <input
            type="number"
            aria-label={props.label("Loudness target (LUFS)")}
            min={props.view.render_limits!.target_lufs[0]}
            max={props.view.render_limits!.target_lufs[1]}
            step="0.5"
            value={props.view.render!.target_lufs}
            onChange={(e) => patch({ target_lufs: Number(e.currentTarget.value) })}
          />
        </label>
        <label>
          {props.label("Output rate (Hz)")}{" "}
          <select
            aria-label={props.label("Output rate (Hz)")}
            value={props.view.render!.output_rate ?? ""}
            onChange={(e) =>
              patch({
                output_rate: e.currentTarget.value === "" ? null : Number(e.currentTarget.value),
              })
            }
          >
            <option value="">{props.label("Automatic device rate")}</option>
            <For each={props.view.render_limits!.output_rates}>
              {(r) => <option value={r}>{r}</option>}
            </For>
          </select>
        </label>
        <label>
          {props.label("Resampling quality")}{" "}
          <select
            aria-label={props.label("Resampling quality")}
            value={props.view.render!.quality}
            onChange={(e) => patch({ quality: e.currentTarget.value })}
          >
            <For each={props.view.render_limits!.quality}>
              {(q) => <option value={q}>{props.label(q)}</option>}
            </For>
          </select>
        </label>
        <label>
          {props.label("Playback reserve (ms)")}{" "}
          <input
            type="number"
            aria-label={props.label("Playback reserve (ms)")}
            min={props.view.render_limits!.buffer_ms[0]}
            max={props.view.render_limits!.buffer_ms[1]}
            step="50"
            value={props.view.render!.buffer_ms}
            onChange={(e) => patch({ buffer_ms: Number(e.currentTarget.value) })}
          />
        </label>
        <p>
          {props.label(
            "Applied when playback reopens. A larger reserve increases startup and recovery latency; high quality uses more CPU only when resampling.",
          )}
        </p>
      </fieldset>
    </Show>
  );
}
