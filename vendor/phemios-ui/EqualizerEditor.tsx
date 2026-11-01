import { watchEqualizerValues } from "./equalizer-lifecycle";
import { createSignal, onCleanup, Show, For } from "solid-js";
import { Button } from "./Button";
import { EqualizerController, type EqControls, type EqView } from "./equalizer-editor";
import { RoomCorrection } from "./RoomCorrection";
import { SourceChannels } from "./SourceChannels";
import { EffectsEditor } from "./EffectsEditor";
import { AutoEqCatalogue } from "./AutoEqCatalogue";
import { AutoEqImport } from "./AutoEqImport";
import { EqualizerCurve } from "./EqualizerCurve";
import { EqualizerBands } from "./EqualizerBands";
import "./EqualizerEditor.css";
export interface EqualizerEditorProps {
  scope: unknown;
  disabled?: boolean;
  read: () => Promise<string>;
  inspect: (text: string, rate: number) => Promise<string>;
  commit: (text: string) => void | Promise<void>;
  label?: (key: string) => string;
  operate?: ((text: string, request: string) => Promise<string>) | undefined;
}
/** Shared complete-profile editor; changes remain a draft until explicitly applied. */
export function EqualizerEditor(props: EqualizerEditorProps) {
  const model = new EqualizerController(
    {
      scope: () => props.scope,
      disabled: () => Boolean(props.disabled),
      read: () => props.read(),
      inspect: (text, rate) => props.inspect(text, rate),
      commit: (text) => props.commit(text),
      operate: (text, request) =>
        props.operate
          ? props.operate(text, request)
          : Promise.reject(Error("Profile editing requires the current Aède core.")),
    },
    (next) => setState(next),
  );
  const [state, setState] = createSignal(model.state),
    [channel, setChannel] = createSignal(0),
    [roomBusy, setRoomBusy] = createSignal(false);
  const label = (text: string) => props.label?.(text) ?? text;
  const disabled = () => Boolean(props.disabled || state().busy || state().gesturing || roomBusy());
  const controlsDisabled = () =>
    Boolean(props.disabled || roomBusy() || (state().busy && !state().inspecting));
  const formsDisabled = () => controlsDisabled() || state().gesturing;
  watchEqualizerValues([() => props.scope, () => Boolean(props.disabled)], () => {
    model.retire();
    setChannel(0);
  });
  onCleanup(() => model.retire());
  const edit = (change: (controls: EqControls, view: EqView) => void) => void model.edit(change);
  const settings = () =>
    channel() === 1 ? state().view!.equalizer.right! : state().view!.equalizer;
  return (
    <details class="equalizer-editor">
      <summary>{label("Equalization")}</summary>
      <div class="equalizer-toolbar">
        <Button type="button" disabled={disabled()} onClick={() => void model.load()}>
          {label("Load current profile")}
        </Button>
        <label>
          {label("Display rate")}{" "}
          <select
            value={state().rate}
            disabled={disabled()}
            onChange={(e) => void model.rate(Number(e.currentTarget.value))}
          >
            <For
              each={[
                8000, 16000, 22050, 32000, 44100, 48000, 88200, 96000, 176400, 192000, 352800,
                384000,
              ]}
            >
              {(rate) => <option value={rate}>{rate} Hz</option>}
            </For>
          </select>
        </label>
        <Button
          type="button"
          disabled={disabled() || !state().dirty || Boolean(state().error)}
          onClick={() => void model.apply()}
        >
          {label("Apply to playback")}
        </Button>
      </div>
      <p>
        {label(
          "Compatible filter changes use a short transition. Gain, protection and output changes apply when playback reopens.",
        )}
      </p>
      <Show when={state().error}>
        <p role="alert">{state().error}</p>
      </Show>
      <Show when={state().view}>
        {(view) => (
          <>
            <div class="equalizer-toolbar">
              <label>
                <input
                  type="checkbox"
                  checked={view().equalizer.enabled}
                  disabled={formsDisabled()}
                  onChange={(e) => {
                    const enabled = e.currentTarget.checked;
                    edit((root) => {
                      root.enabled = enabled;
                    });
                  }}
                />{" "}
                {label("Enabled")}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={view().equalizer.channels_linked}
                  disabled={formsDisabled()}
                  onChange={(e) => {
                    const linked = e.currentTarget.checked;
                    setChannel(0);
                    edit((root) => {
                      if (!linked && !root.right)
                        root.right = {
                          ...structuredClone(root),
                          enabled: true,
                          channels_linked: true,
                          right: null,
                        };
                      root.channels_linked = linked;
                    });
                  }}
                />{" "}
                {label("Linked channels")}
              </label>
              <select
                aria-label={label("Channel")}
                value={channel()}
                disabled={formsDisabled()}
                onChange={(e) => setChannel(Number(e.currentTarget.value))}
              >
                <option value="0">
                  {label(view().equalizer.channels_linked ? "Both channels" : "Left channel")}
                </option>
                <option value="1" disabled={view().equalizer.channels_linked}>
                  {label("Right channel")}
                </option>
              </select>
              <label>
                {label("Mode")}{" "}
                <select
                  value={settings().mode}
                  disabled={formsDisabled()}
                  onChange={(e) => {
                    const mode = e.currentTarget.value,
                      selectedChannel = channel();
                    edit((root) => {
                      (selectedChannel === 1 ? root.right! : root).mode = mode;
                    });
                  }}
                >
                  <For each={view().modes}>
                    {(mode) => (
                      <option value={mode}>
                        {mode === "parametric"
                          ? label("Parametric")
                          : `${label("Graphic")} ${mode.replace("graphic_", "")}`}
                      </option>
                    )}
                  </For>
                </select>
              </label>
              <Show when={settings().mode === "parametric"}>
                <label>
                  {label("Bands")}{" "}
                  <input
                    type="number"
                    min={view().limits.band_count[0]}
                    max={view().limits.band_count[1]}
                    step="1"
                    value={settings().band_count}
                    disabled={formsDisabled()}
                    onChange={(e) => {
                      const count = Number(e.currentTarget.value),
                        selectedChannel = channel();
                      edit((root, meta) => {
                        const target = selectedChannel === 1 ? root.right! : root;
                        target.band_count = count;
                        if (Number.isInteger(count) && count <= meta.limits.band_count[1])
                          while (target.bands.length < count)
                            target.bands.push(structuredClone(meta.default_band));
                      });
                    }}
                  />
                </label>
              </Show>
            </div>
            <Show when={props.operate && view().effects}>
              {(effects) => (
                <EffectsEditor
                  view={effects()}
                  disabled={formsDisabled()}
                  label={label}
                  operate={(request) => void model.operation(request)}
                />
              )}
            </Show>
            <EqualizerCurve
              view={view()}
              channel={channel()}
              label={label}
              controls={{
                disabled: controlsDisabled() || !props.operate || view().editor_version !== 1,
                begin: () => model.beginGesture(),
                point: (id, request) => void model.point(id, request),
                end: (id, cancel) => model.endGesture(id, cancel),
                key: (request) => void model.operation(request),
              }}
            />
            <Show when={props.operate && view().editor_version === 1}>
              <p>
                {label(
                  "Drag points to change frequency and gain. Arrow keys adjust them; Shift is finer, Alt+Up/Down adjusts Q. Escape cancels a drag.",
                )}
              </p>
              <Show when={view().autoeq_catalogue?.version === 1}>
                <AutoEqCatalogue
                  view={view()}
                  channel={channel()}
                  disabled={disabled()}
                  label={label}
                  query={(request) => model.query(request)}
                  download={(request) => void model.operation(request)}
                />
              </Show>
              <AutoEqImport
                view={view()}
                channel={channel()}
                disabled={disabled()}
                label={label}
                import={(request) => void model.operation(request)}
              />
            </Show>
            <Show when={view().room && props.operate && state().document}>
              <RoomCorrection
                document={state().document!}
                controls={view().room!}
                rate={state().rate}
                disabled={Boolean(props.disabled || state().busy || state().gesturing)}
                label={label}
                service={(request) => props.operate!(state().document!, JSON.stringify(request))}
                operation={(request) => void model.operation(request)}
                busy={setRoomBusy}
              />
            </Show>
            <Show when={view().source_channels}>
              <SourceChannels
                view={view().source_channels!}
                equalizer={view()}
                disabled={formsDisabled()}
                label={label}
                operation={(request) => void model.operation(request)}
              />
            </Show>
            <EqualizerBands
              view={view()}
              channel={channel()}
              disabled={formsDisabled()}
              label={label}
              edit={edit}
            />
            <p>
              {label(
                "Modes retain their settings. The actual output clock is checked again at playback.",
              )}
            </p>
            <Show when={state().dirty}>
              <p role="status">{label("Unapplied changes")}</p>
            </Show>
          </>
        )}
      </Show>
    </details>
  );
}
