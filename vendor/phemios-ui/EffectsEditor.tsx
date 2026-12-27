import { CheckboxRow } from "./CheckboxRow";
import { ChoiceSelect } from "./ChoiceSelect";
import { Show } from "solid-js";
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
  const control = (key: "cutoff_hz" | "feed_db" | "delay_us", label: string, step: number) => (
    <label>
      {props.label(label)}{" "}
      <input
        type="number"
        aria-label={props.label(label)}
        min={props.view.limits[key]?.[0]}
        max={props.view.limits[key]?.[1]}
        step={step}
        value={number(props.view.crossfeed_config[key] ?? 0)}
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
            <ChoiceSelect
              value={props.view.crossfeed_preset_id ?? ""}
              disabled={props.disabled}
              onChange={(e: string) => props.operate({ action: "crossfeed_preset", id: e })}
              label={props.label("Crossfeed preset")}
              options={[
                { value: String(""), label: [props.label("Custom")].join(""), disabled: true },
                ...(props.view.crossfeed_presets ?? []).map((p) => ({
                  value: String(p.id),
                  label: [props.label(p.id)].join(""),
                })),
              ]}
            />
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
          <Show when={props.view.limits.delay_us}>
            {control("delay_us", "Opposite-ear delay (µs)", 1)}
            <label>
              {props.label("Head-shadow slope (dB/octave)")}{" "}
              <ChoiceSelect
                value={props.view.crossfeed_config.slope_db_oct ?? ""}
                disabled={props.disabled}
                onChange={(e: string) => patch({ crossfeed_config: { slope_db_oct: Number(e) } })}
                label={props.label("Head-shadow slope (dB/octave)")}
                options={[
                  ...(props.view.slopes_db_oct ?? []).map((slope) => ({
                    value: String(slope),
                    label: [slope].join(""),
                  })),
                ]}
              />
            </label>
          </Show>
          <CheckboxRow
            checked={props.view.crossfeed_config.direct_db === null}
            onChange={(e) =>
              patch({
                crossfeed_config: {
                  direct_db: e.currentTarget.checked ? null : props.view.direct_attenuation_db,
                },
              })
            }
          >
            {" "}
            {props.label("Linked direct-path compensation")}
          </CheckboxRow>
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
        <Show when={typeof props.view.equalizer_compensation === "boolean"}>
          <fieldset disabled={props.disabled}>
            <legend>{props.label("EQ level compensation")}</legend>
            <CheckboxRow
              checked={props.view.equalizer_compensation}
              onChange={(e) => patch({ equalizer_compensation: e.currentTarget.checked })}
            >
              {props.label("Match estimated EQ level")}
            </CheckboxRow>
            <p>
              {props.label("Prepared compensation (dB)")}:{" "}
              {number(props.view.equalizer_compensation_db ?? 0)}
            </p>
            <p>
              {props.label(
                "Fixed pink-spectrum estimate, bounded to ±12 dB. Programme loudness can differ; clipping protection takes priority.",
              )}
            </p>
          </fieldset>
        </Show>
        <fieldset disabled={props.disabled}>
          <legend>{props.label("True-peak protection")}</legend>
          <CheckboxRow
            checked={props.view.true_peak}
            onChange={(e) => patch({ true_peak: e.currentTarget.checked })}
          >
            {" "}
            {props.label("Enabled")}
          </CheckboxRow>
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
            "Draft settings need Apply. Compatible filters use a short transition; normalization, protection and output settings require playback to stop and restart.",
          )}
        </p>
      </details>
    </>
  );
}
