import { CheckboxRow } from "./CheckboxRow";
import { ChoiceSelect } from "./ChoiceSelect";
import { createSignal, For, Show } from "solid-js";
import { Button } from "./Button";
import { SourceChannelFilters } from "./SourceChannelFilters";
import type { EqControls, EqView } from "./equalizer-view";
export interface SourceChannel {
  gain_db: number;
  inverted: boolean;
  delay_ms: number;
  equalizer: EqControls;
  has_impulse: boolean;
}
export interface SourceView {
  profile: {
    enabled: boolean;
    layout_mask: number;
    matrix: number[][];
    channels: SourceChannel[];
  } | null;
  layouts: { mask: number; name: string }[];
  roles: string[] | null;
  limits: Record<string, [number, number]>;
}
/** Controls describe the source mask; the SDK rejects a different actual source layout. */
export function SourceChannels(props: {
  view: SourceView;
  equalizer: EqView;
  disabled: boolean;
  label: (s: string) => string;
  operation: (r: Record<string, unknown>) => void;
}) {
  const [layout, setLayout] = createSignal(63),
    [channel, setChannel] = createSignal(0);
  const selected = () => Math.min(channel(), (props.view.profile?.channels.length ?? 1) - 1);
  const patch = (channel_settings: Record<string, unknown>) =>
    props.operation({ action: "pre_patch", channel: selected(), channel_settings });
  return (
    <details class="effects-editor source-channels">
      <summary>{props.label("Source channels before output mapping")}</summary>
      <p>
        {props.label(
          "Choose the exact source speaker layout. Other layouts are refused. Source changes apply when playback reopens; compatible outputs preserve up to eight channels.",
        )}
      </p>
      <fieldset disabled={props.disabled}>
        <ChoiceSelect
          value={layout()}
          disabled={props.disabled}
          onChange={(e: string) => setLayout(Number(e))}
          label={props.label("Source speaker layout")}
          options={[
            ...(props.view.layouts ?? []).map((v) => ({
              value: String(v.mask),
              label: [v.name].join(""),
            })),
          ]}
        />
        <Button
          type="button"
          disabled={!!props.view.profile}
          onClick={() => props.operation({ action: "pre_setup", layout_mask: layout() })}
        >
          {props.label("Create source-channel settings")}
        </Button>
        <Show when={props.view.profile}>
          {(p) => (
            <>
              <CheckboxRow
                checked={p().enabled}
                onChange={(e) =>
                  props.operation({
                    action: "pre_patch",
                    settings: { enabled: e.currentTarget.checked },
                  })
                }
              >
                {props.label("Enabled")}
              </CheckboxRow>
              <Button
                type="button"
                onClick={() => props.operation({ action: "pre_replace", profile: null })}
              >
                {props.label("Remove source-channel settings")}
              </Button>
              <ChoiceSelect
                value={selected()}
                disabled={props.disabled}
                onChange={(e: string) => setChannel(Number(e))}
                label={props.label("Source channel")}
                options={[
                  ...(props.view.roles ?? []).map((role, i) => ({
                    value: String(i),
                    label: [role].join(""),
                  })),
                ]}
              />
              <Show when={p().channels[selected()]}>
                {(c) => (
                  <>
                    <label>
                      {props.label("Gain")} dB{" "}
                      <input
                        type="number"
                        min={props.view.limits.gain_db?.[0]}
                        max={props.view.limits.gain_db?.[1]}
                        step="0.1"
                        value={c().gain_db}
                        onChange={(e) => patch({ gain_db: Number(e.currentTarget.value) })}
                      />
                    </label>
                    <CheckboxRow
                      checked={c().inverted}
                      onChange={(e) => patch({ inverted: e.currentTarget.checked })}
                    >
                      {props.label("Invert polarity")}
                    </CheckboxRow>
                    <label>
                      {props.label("Channel delay")} ms{" "}
                      <input
                        type="number"
                        min="0"
                        max={props.view.limits.delay_ms?.[1]}
                        step="0.01"
                        value={c().delay_ms}
                        onChange={(e) => patch({ delay_ms: Number(e.currentTarget.value) })}
                      />
                    </label>
                    <SourceChannelFilters
                      channel={c()}
                      view={props.equalizer}
                      label={props.label}
                      patch={patch}
                    />
                  </>
                )}
              </Show>
              <details class="routing-matrix">
                <summary>
                  {props.label("Routing matrix (rows: destination, columns: source)")}
                </summary>
                <table>
                  <thead>
                    <tr>
                      <th />
                      <For each={props.view.roles ?? []}>{(r) => <th>{r}</th>}</For>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={p().matrix}>
                      {(row, i) => (
                        <tr>
                          <th>{props.view.roles?.[i()]}</th>
                          <For each={row}>
                            {(value, j) => (
                              <td>
                                <input
                                  type="number"
                                  aria-label={`${props.view.roles?.[i()]} ← ${props.view.roles?.[j()]}`}
                                  min="-2"
                                  max="2"
                                  step="0.1"
                                  value={value}
                                  onChange={(e) => {
                                    const matrix = structuredClone(p().matrix);
                                    const r = matrix[i()];
                                    if (r) r[j()] = Number(e.currentTarget.value);
                                    props.operation({ action: "pre_patch", settings: { matrix } });
                                  }}
                                />
                              </td>
                            )}
                          </For>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </details>
            </>
          )}
        </Show>
      </fieldset>
    </details>
  );
}
