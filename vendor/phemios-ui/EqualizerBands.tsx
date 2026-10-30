import { For, Index, Show } from "solid-js";
import type { EqBand, EqControls, EqView } from "./equalizer-editor";
export function EqualizerBands(props: {
  view: EqView;
  channel: number;
  disabled: boolean;
  label: (key: string) => string;
  edit: (change: (controls: EqControls, view: EqView) => void) => void;
}) {
  const channel = () => props.view.response.channels[props.channel]!;
  const change = (index: number, patch: Partial<EqBand>) => {
    const selectedChannel = props.channel;
    props.edit((root) => {
      const settings = selectedChannel === 1 ? root.right! : root;
      Object.assign(settings.bands[index]!, patch);
    });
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
                      <select
                        aria-label={`${props.label("Band")} ${index + 1} ${props.label("Filter")}`}
                        value={band().kind}
                        disabled={props.disabled}
                        onChange={(e) =>
                          change(index, {
                            kind: e.currentTarget.value,
                            ...(!props.view.gain_kinds.includes(e.currentTarget.value)
                              ? { gain_db: 0 }
                              : {}),
                          })
                        }
                      >
                        <For each={props.view.kinds}>
                          {(kind) => <option value={kind}>{props.label(kind)}</option>}
                        </For>
                      </select>
                    </td>
                    <td>{number(index, band, "frequency_hz", "Frequency")}</td>
                    <td>{number(index, band, "gain_db", "Gain")}</td>
                    <td>{number(index, band, "q", "Width")}</td>
                  </tr>
                )}
              </Index>
            </tbody>
          </table>
        </div>
      }
    >
      <div class="equalizer-graphic">
        <Index each={channel().bands}>
          {(band, index) => (
            <label class="equalizer-graphic-band">
              <span>
                {band().frequency_hz >= 1000
                  ? `${band().frequency_hz / 1000}k`
                  : band().frequency_hz}
              </span>
              <input
                type="range"
                aria-label={`${band().frequency_hz} Hz ${props.label("Gain")}`}
                min={props.view.limits.gain_db[0]}
                max={props.view.limits.gain_db[1]}
                step="0.1"
                value={band().gain_db}
                disabled={props.disabled}
                onChange={(e) => {
                  const gain = Number(e.currentTarget.value),
                    selectedChannel = props.channel,
                    key = channel().graphic_key!;
                  props.edit((root) => {
                    (selectedChannel === 1 ? root.right! : root).graphic[key]![index] = gain;
                  });
                }}
              />
              <input
                type="number"
                aria-label={`${band().frequency_hz} Hz dB`}
                min={props.view.limits.gain_db[0]}
                max={props.view.limits.gain_db[1]}
                step="0.1"
                value={band().gain_db}
                disabled={props.disabled}
                onChange={(e) => {
                  const gain = Number(e.currentTarget.value),
                    selectedChannel = props.channel,
                    key = channel().graphic_key!;
                  props.edit((root) => {
                    (selectedChannel === 1 ? root.right! : root).graphic[key]![index] = gain;
                  });
                }}
              />
            </label>
          )}
        </Index>
      </div>
    </Show>
  );
}
