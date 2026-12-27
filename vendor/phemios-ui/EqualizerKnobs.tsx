import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import { Index, Show } from "solid-js";
import { RotaryControl } from "./RotaryControl";
import { formatEqualizerNumber, type EqControls, type EqView } from "./equalizer-view";
/** Alternate presentation of the same retained bands; Aède still inspects every edit. */
export function EqualizerKnobs(props: {
  view: EqView;
  channel: number;
  disabled: boolean;
  remove?: ((band: number) => void) | undefined;
  label: (text: string) => string;
  edit: (change: (root: EqControls, view: EqView) => void) => void;
}) {
  const channel = () => props.view.response.channels[props.channel]!;
  const change = (index: number, key: "frequency_hz" | "gain_db" | "q", value: number) => {
    const selected = props.channel,
      graphic = channel().graphic_key;
    props.edit((root) => {
      const settings = selected === 1 ? root.right! : root;
      if (graphic) settings.graphic[graphic]![index] = value;
      else settings.bands[index]![key] = value;
    });
  };
  return (
    <div class="equalizer-knobs">
      <Index each={channel().bands}>
        {(band, index) => (
          <section class="equalizer-knob-band">
            <h4>
              {props.label("Band")} {index + 1} · {props.label(band().kind)}
              <Show when={props.remove && !channel().graphic_key}>
                <IconButton
                  icon={<X />}
                  size="row"
                  label={`${props.label("Remove band")} ${index + 1}`}
                  disabled={props.disabled || channel().bands.length <= 1}
                  onClick={() => props.remove?.(index)}
                />
              </Show>
            </h4>
            <div class="equalizer-knob-values">
              <RotaryControl
                label={`${props.label("Band")} ${index + 1} ${props.label("Frequency")}`}
                value={band().frequency_hz}
                min={props.view.limits.frequency_hz[0]}
                max={Math.min(
                  props.view.limits.frequency_hz[1],
                  props.view.response.sample_rate * 0.49,
                )}
                step={1}
                display={`${Math.round(band().frequency_hz)} Hz`}
                disabled={props.disabled || !!channel().graphic_key}
                onInput={(value) => change(index, "frequency_hz", value)}
              />
              <RotaryControl
                label={`${props.label("Band")} ${index + 1} ${props.label("Gain")}`}
                value={band().gain_db}
                min={props.view.limits.gain_db[0]}
                max={props.view.limits.gain_db[1]}
                step={0.1}
                display={`${formatEqualizerNumber(band().gain_db)} dB`}
                disabled={props.disabled || !props.view.gain_kinds.includes(band().kind)}
                onInput={(value) => change(index, "gain_db", value)}
                onReset={() => change(index, "gain_db", 0)}
              />
              <RotaryControl
                label={`${props.label("Band")} ${index + 1} Q`}
                value={band().q}
                min={props.view.limits.q[0]}
                max={props.view.limits.q[1]}
                step={0.1}
                display={formatEqualizerNumber(band().q)}
                disabled={props.disabled || !!channel().graphic_key}
                onInput={(value) => change(index, "q", value)}
              />
            </div>
          </section>
        )}
      </Index>
    </div>
  );
}
