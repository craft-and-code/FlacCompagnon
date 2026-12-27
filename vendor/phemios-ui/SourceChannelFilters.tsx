import { CheckboxRow } from "./CheckboxRow";
import { ChoiceSelect } from "./ChoiceSelect";
import { createSignal, For } from "solid-js";
import { Button } from "./Button";
import type { SourceChannel } from "./SourceChannels";
import type { EqView, EqBand } from "./equalizer-view";
/** Reuses Aède's filter schema and validation; no coefficients are computed in this view. */
export function SourceChannelFilters(props: {
  channel: SourceChannel;
  view: EqView;
  label: (s: string) => string;
  patch: (r: Record<string, unknown>) => void;
}) {
  const [ir, setIr] = createSignal(""),
    [error, setError] = createSignal("");
  const eq = (change: (e: SourceChannel["equalizer"]) => void) => {
    const next = structuredClone(props.channel.equalizer);
    change(next);
    props.patch({ equalizer: next });
  };
  const band = (index: number, change: Partial<EqBand>) =>
    eq((e) => {
      e.mode = "parametric";
      const b = e.bands[index];
      if (b) e.bands[index] = { ...b, ...change };
    });
  return (
    <details>
      <summary>{props.label("Channel EQ and mono impulse")}</summary>
      <CheckboxRow
        checked={props.channel.equalizer.enabled}
        onChange={(e) =>
          eq((c) => {
            c.enabled = e.currentTarget.checked;
          })
        }
      >
        {props.label("Enabled")}
      </CheckboxRow>
      <label>
        {props.label("Bands")}{" "}
        <input
          type="number"
          min="1"
          max="32"
          value={props.channel.equalizer.band_count}
          onChange={(e) =>
            eq((c) => {
              c.band_count = Number(e.currentTarget.value);
              c.mode = "parametric";
              while (c.bands.length < c.band_count && c.bands.length < 32)
                c.bands.push(structuredClone(props.view.default_band));
            })
          }
        />
      </label>
      <For each={props.channel.equalizer.bands.slice(0, props.channel.equalizer.band_count)}>
        {(b, i) => (
          <div class="equalizer-toolbar">
            <input
              aria-label={`${props.label("Enabled")} ${i() + 1}`}
              type="checkbox"
              checked={b.enabled}
              onChange={(e) => band(i(), { enabled: e.currentTarget.checked })}
            />
            <ChoiceSelect
              value={b.kind}
              onChange={(e: string) => band(i(), { kind: e })}
              label={`${props.label("Filter")} ${i() + 1}`}
              options={[
                ...(props.view.kinds ?? []).map((k) => ({
                  value: String(k),
                  label: [props.label(k)].join(""),
                })),
              ]}
            />
            <For each={["frequency_hz", "gain_db", "q"] as const}>
              {(key) => (
                <label>
                  {props.label(key)}{" "}
                  <input
                    type="number"
                    step="any"
                    value={b[key]}
                    onChange={(e) => band(i(), { [key]: Number(e.currentTarget.value) })}
                  />
                </label>
              )}
            </For>
          </div>
        )}
      </For>
      <p>
        {props.label("Mono IR JSON: sample_rate, channels: 1, samples. Existing IR:")}{" "}
        {props.channel.has_impulse ? props.label("Enabled") : "—"}
      </p>
      <textarea
        aria-label={props.label("Mono impulse JSON")}
        value={ir()}
        onInput={(e) => setIr(e.currentTarget.value)}
      />
      <Button
        type="button"
        onClick={() => {
          try {
            if (ir().length > 4 * 1024 * 1024) throw Error(props.label("Profile exceeds 4 MiB."));
            const impulse: unknown = JSON.parse(ir());
            props.patch({ impulse });
            setError("");
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        {props.label("Load channel impulse")}
      </Button>
      <Button
        type="button"
        disabled={!props.channel.has_impulse}
        onClick={() => props.patch({ impulse: null })}
      >
        {props.label("Clear channel impulse")}
      </Button>
      <p role="alert">{error()}</p>
    </details>
  );
}
