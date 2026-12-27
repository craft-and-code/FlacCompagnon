import { ChoiceSelect } from "./ChoiceSelect";
import { Button } from "./Button";
import { Show } from "solid-js";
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
          <ChoiceSelect
            value={props.view.normalize ?? ""}
            disabled={props.disabled}
            onChange={(e: string) => patch({ normalize: e })}
            label={props.label("Normalization")}
            options={[
              ...(props.view.normalization_modes ?? []).map((m) => ({
                value: String(m),
                label: [props.label(m)].join(""),
              })),
            ]}
          />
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
          <ChoiceSelect
            value={props.view.render!.output_rate ?? ""}
            disabled={props.disabled}
            onChange={(e: string) =>
              patch({
                output_rate: e === "" ? null : Number(e),
              })
            }
            label={props.label("Output rate (Hz)")}
            options={[
              { value: String(""), label: [props.label("Automatic device rate")].join("") },
              ...(props.view.render_limits!.output_rates ?? []).map((r) => ({
                value: String(r),
                label: [r].join(""),
              })),
            ]}
          />
        </label>
        <label>
          {props.label("Resampling quality")}{" "}
          <ChoiceSelect
            value={props.view.render!.quality}
            disabled={props.disabled}
            onChange={(e: string) => patch({ quality: e })}
            label={props.label("Resampling quality")}
            options={[
              ...(props.view.render_limits!.quality ?? []).map((q) => ({
                value: String(q),
                label: [props.label(q)].join(""),
              })),
            ]}
          />
        </label>
        <div class="render-reserve">
          <label>
            {props.label("Playback reserve (ms)")}{" "}
            <input
              type="number"
              aria-label={props.label("Playback reserve (ms)")}
              min={props.view.render_limits!.buffer_ms[0]}
              max={props.view.render_limits!.buffer_ms[1]}
              step="1"
              value={props.view.render!.buffer_ms}
              onChange={(e) => patch({ buffer_ms: e.currentTarget.valueAsNumber })}
            />
          </label>
          <Button
            type="button"
            disabled={
              props.disabled ||
              props.view.render!.buffer_ms === props.view.render_limits!.buffer_ms[0]
            }
            onClick={() => patch({ buffer_ms: props.view.render_limits!.buffer_ms[0] })}
          >
            {props.label("Use shortest reserve")}
          </Button>
        </div>
        <p>{props.label("A larger reserve absorbs delays when receiving audio from Aède.")}</p>
        <p>
          {props.label(
            "Applied when playback reopens. A larger reserve increases startup and recovery latency; high quality uses more CPU only when resampling.",
          )}
        </p>
      </fieldset>
    </Show>
  );
}
