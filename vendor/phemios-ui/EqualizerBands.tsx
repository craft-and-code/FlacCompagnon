import { X } from "lucide-solid";
import { IconButton } from "./IconButton";
import { ChoiceSelect } from "./ChoiceSelect";
import { createEffect, createSignal, Index, Show } from "solid-js";
import type { EqBand, EqControls, EqView } from "./equalizer-editor";
export function EqualizerBands(props: {
  view: EqView;
  channel: number;
  disabled: boolean;
  inspecting?: boolean;
  remove?: ((band: number) => void) | undefined;
  label: (key: string) => string;
  edit: (change: (controls: EqControls, view: EqView) => void, key?: string) => void;
}) {
  const channel = () => props.view.response.channels[props.channel]!;
  const [draftGains, setDraftGains] = createSignal<Record<string, number>>({});
  createEffect(() => {
    if (!props.inspecting) setDraftGains({});
  });
  const graphicBand = (index: number) => `${props.channel}:${channel().graphic_key}:${index}`;
  const change = (index: number, patch: Partial<EqBand>) => {
    const selectedChannel = props.channel;
    props.edit((root) => {
      const settings = selectedChannel === 1 ? root.right! : root;
      Object.assign(settings.bands[index]!, patch);
    });
  };
  const changeGraphic = (index: number, gain: number) => {
    const key = channel().graphic_key;
    if (props.disabled || !key || !Number.isFinite(gain)) return;
    const band = graphicBand(index);
    setDraftGains((gains) => ({ ...gains, [band]: gain }));
    const selectedChannel = props.channel;
    props.edit((root) => {
      root.enabled = true;
      (selectedChannel === 1 ? root.right! : root).graphic[key]![index] = gain;
    }, band);
  };
  const number = (
    index: number,
    band: () => EqBand,
    key: "frequency_hz" | "gain_db" | "q",
    label: string,
  ) => (
    <input
      type="number"
      aria-label={`${props.label("Band")} ${index + 1} ${props.label(label)}`}
      value={band()[key]}
      min={props.view.limits[key][0]}
      max={props.view.limits[key][1]}
      step={key === "frequency_hz" ? 1 : 0.1}
      disabled={
        props.disabled || (key === "gain_db" && !props.view.gain_kinds.includes(band().kind))
      }
      onChange={(e) => change(index, { [key]: Number(e.currentTarget.value) })}
    />
  );
  return (
    <Show
      when={channel().graphic_key}
      fallback={
        <div class="equalizer-parametric-scroll">
          <table class="equalizer-parametric">
            <thead>
              <tr>
                <th>{props.label("Band")}</th>
                <th>{props.label("Enabled")}</th>
                <th>{props.label("Filter")}</th>
                <th>Hz</th>
                <th>dB</th>
                <th>Q</th>
                <Show when={props.remove}>
                  <th>
                    <span class="sr-only">{props.label("Remove band")}</span>
                  </th>
                </Show>
              </tr>
            </thead>
            <tbody>
              <Index each={channel().bands}>
                {(band, index) => (
                  <tr>
                    <td>{index + 1}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${props.label("Band")} ${index + 1} ${props.label("Enabled")}`}
                        checked={band().enabled}
                        disabled={props.disabled}
                        onChange={(e) => change(index, { enabled: e.currentTarget.checked })}
                      />
                    </td>
                    <td>
                      <ChoiceSelect
                        value={band().kind}
                        disabled={props.disabled}
                        onChange={(e: string) =>
                          change(index, {
                            kind: e,
                            ...(!props.view.gain_kinds.includes(e) ? { gain_db: 0 } : {}),
                          })
                        }
                        label={`${props.label("Band")} ${index + 1} ${props.label("Filter")}`}
                        options={(props.view.kinds ?? []).map((kind) => ({
                          value: kind,
                          label: props.label(kind),
                        }))}
                      />
                    </td>
                    <td>{number(index, band, "frequency_hz", "Frequency")}</td>
                    <td>{number(index, band, "gain_db", "Gain")}</td>
                    <td>{number(index, band, "q", "Width")}</td>
                    <Show when={props.remove}>
                      <td>
                        <IconButton
                          icon={<X />}
                          size="row"
                          label={`${props.label("Remove band")} ${index + 1}`}
                          disabled={props.disabled || channel().bands.length <= 1}
                          onClick={() => props.remove?.(index)}
                        />
                      </td>
                    </Show>
                  </tr>
                )}
              </Index>
            </tbody>
          </table>
        </div>
      }
    >
      <div class="equalizer-graphic" role="group" aria-label={props.label("Graphic")}>
        <Index each={channel().bands}>
          {(band, index) => {
            const gain = () => draftGains()[graphicBand(index)] ?? band().gain_db;
            return (
              <div class="equalizer-graphic-band">
                <span>
                  {band().frequency_hz >= 1000
                    ? `${band().frequency_hz / 1000}k`
                    : band().frequency_hz}
                </span>
                <input
                  type="range"
                  aria-orientation="vertical"
                  aria-label={`${band().frequency_hz} Hz ${props.label("Gain")}`}
                  aria-valuetext={`${gain()} dB`}
                  min={props.view.limits.gain_db[0]}
                  max={props.view.limits.gain_db[1]}
                  step="0.1"
                  value={gain()}
                  disabled={props.disabled}
                  title={props.label("Double-click to reset to zero")}
                  onInput={(e) => changeGraphic(index, e.currentTarget.valueAsNumber)}
                  onDblClick={() => changeGraphic(index, 0)}
                />
                <input
                  type="number"
                  aria-label={`${band().frequency_hz} Hz dB`}
                  min={props.view.limits.gain_db[0]}
                  max={props.view.limits.gain_db[1]}
                  step="0.1"
                  value={gain()}
                  disabled={props.disabled}
                  onChange={(e) => changeGraphic(index, e.currentTarget.valueAsNumber)}
                />
              </div>
            );
          }}
        </Index>
      </div>
    </Show>
  );
}
