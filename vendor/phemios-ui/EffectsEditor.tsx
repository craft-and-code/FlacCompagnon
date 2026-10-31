import { For, Show } from "solid-js";
import { RenderSettings } from "./RenderSettings";
import { Button } from "./Button";
import { ImpulseView } from "./ImpulseView";
import type { EffectsView } from "./effects-view";
import { formatEqualizerNumber as number } from "./equalizer-view";
import "./EffectsEditor.css";
export function EffectsEditor(props: {
  view: EffectsView;
  disabled: boolean;
  label: (s: string) => string;
  operate: (request: Record<string, unknown>) => void;
}) {
  const patch = (settings: Record<string, unknown>) =>
    props.operate({ action: "effects_patch", settings });
  const control = (key: "cutoff_hz" | "feed_db", label: string, step: number) => (
    <label>
      {props.label(label)}{" "}
      <input
        type="number"
        aria-label={props.label(label)}
        min={props.view.limits[key][0]}
        max={props.view.limits[key][1]}
        step={step}
        value={number(props.view.crossfeed_config[key])}
        disabled={props.disabled}
        onChange={(e) => patch({ crossfeed_config: { [key]: Number(e.currentTarget.value) } })}
      />
    </label>
  );
  return (
    <>
      <details class="effects-editor">
        <summary>{props.label("Playback and normalization")}</summary>
        <RenderSettings {...props} />
      </details>
      <details class="effects-editor">
        <summary>{props.label("Crossfeed, convolution and protection")}</summary>
        <fieldset disabled={props.disabled}>
          <legend>{props.label("Advanced headphone crossfeed")}</legend>
          <label>
            {props.label("Crossfeed preset")}{" "}
            <select
              aria-label={props.label("Crossfeed preset")}
              value={props.view.crossfeed_preset_id ?? ""}
              onChange={(e) =>
                props.operate({ action: "crossfeed_preset", id: e.currentTarget.value })
              }
            >
              <option value="" disabled>
                {props.label("Custom")}
              </option>
              <For each={props.view.crossfeed_presets}>
                {(p) => <option value={p.id}>{props.label(p.id)}</option>}
              </For>
            </select>
          </label>
          <p>
            {props.label(
              "Selecting a preset sets wet strength to 1. A larger feed attenuation makes crossfeed lighter.",
            )}
          </p>
          <label>
            {props.label("Wet strength (0 = bypass)")}{" "}
            <input
              type="number"
              aria-label={props.label("Wet strength (0 = bypass)")}
              min={props.view.limits.strength[0]}
              max={props.view.limits.strength[1]}
              step="0.01"
              value={number(props.view.crossfeed)}
              onChange={(e) => patch({ crossfeed: Number(e.currentTarget.value) })}
            />
          </label>
          {control("cutoff_hz", "Crossfeed cutoff (Hz)", 1)}
          {control("feed_db", "Opposite-channel attenuation (dB)", 0.1)}
          <label>
            <input
              type="checkbox"
              checked={props.view.crossfeed_config.direct_db === null}
              onChange={(e) =>
                patch({
                  crossfeed_config: {
                    direct_db: e.currentTarget.checked ? null : props.view.direct_attenuation_db,
                  },
                })
              }
            />{" "}
            {props.label("Linked direct-path compensation")}
          </label>
          <label>
            {props.label("Direct-path attenuation (dB)")}{" "}
            <input
              type="number"
              aria-label={props.label("Direct-path attenuation (dB)")}
              min={props.view.limits.direct_db[0]}
              max={props.view.limits.direct_db[1]}
              step="0.01"
              disabled={props.disabled || props.view.crossfeed_config.direct_db === null}
              value={number(props.view.direct_attenuation_db)}
              onChange={(e) =>
                patch({ crossfeed_config: { direct_db: Number(e.currentTarget.value) } })
              }
            />
          </label>
          <p>
            {props.label(
              "Mono DC gain is compensated. Controls are checked against the selected preview clock.",
            )}
          </p>
        </fieldset>
        <fieldset disabled={props.disabled}>
          <legend>{props.label("True-peak protection")}</legend>
          <label>
            <input
              type="checkbox"
              checked={props.view.true_peak}
              onChange={(e) => patch({ true_peak: e.currentTarget.checked })}
            />{" "}
            {props.label("Enabled")}
          </label>
          <label>
            {props.label("Ceiling (dBTP)")}{" "}
            <input
              type="number"
              aria-label={props.label("Ceiling (dBTP)")}
              min={props.view.ceiling_db_limits[0]}
              max={props.view.ceiling_db_limits[1]}
              step="0.1"
              value={number(props.view.ceiling_db)}
              disabled={props.disabled || !props.view.true_peak}
              onChange={(e) => patch({ ceiling_db: Number(e.currentTarget.value) })}
            />
          </label>
          <p>
            {props.label("Limiter latency")}: {number(props.view.limiter_latency_ms)} ms ·{" "}
            {props.label("Verification reserve")}: {number(props.view.reserve_db)} dB
          </p>
        </fieldset>
        <p>
          {props.label("Conservative filter bound")}: {number(props.view.filter_bound_db)} dB ·{" "}
          {props.label("Normalization reference")}: {props.view.target_lufs} LUFS
        </p>
        <Show
          when={props.view.impulse}
          fallback={
            <p>
              {props.label("No convolution IR loaded. Import a complete profile containing an IR.")}
            </p>
          }
        >
          {(ir) => (
            <>
              <ImpulseView value={ir()} label={props.label} />
              <Button
                type="button"
                tone="secondary"
                disabled={props.disabled}
                onClick={() => patch({ impulse: null })}
              >
                {props.label("Remove IR from draft")}
              </Button>
            </>
          )}
        </Show>
        <p>
          {props.label(
            "These are draft settings. Apply stores the profile for the next output opening.",
          )}
        </p>
      </details>
    </>
  );
}
