import { ChoiceSelect } from "./ChoiceSelect";
import { createEffect, createSignal, on, onCleanup, Show } from "solid-js";
import { Button } from "./Button";
import { RoomCaptureController } from "./room-capture";
/** Native acquisition remains in Aède; every asynchronous reply belongs to this mounted profile. */
export function RoomMicrophone(props: {
  document: string;
  disabled: boolean;
  channel: number;
  label: (s: string) => string;
  service: (r: Record<string, unknown>) => Promise<string>;
  busy: (b: boolean) => void;
  measured: (text: string, source: string, speaker: number) => void;
}) {
  const model = new RoomCaptureController(
    {
      service: (r) => props.service(r),
      measured: (text, source, speaker) => props.measured(text, source, speaker),
      busy: (b) => props.busy(b),
    },
    (next) => setState(next),
  );
  const [state, setState] = createSignal(model.state),
    [input, setInput] = createSignal(""),
    [output, setOutput] = createSignal(""),
    [inputChannel, setInputChannel] = createSignal(0);
  createEffect(
    on(
      () => props.document,
      () => model.retire(),
      { defer: true },
    ),
  );
  createEffect(
    on(
      () => props.disabled,
      (v) => {
        if (v) model.retire();
      },
      { defer: true },
    ),
  );
  onCleanup(() => model.retire());
  return (
    <section>
      <fieldset disabled={props.disabled || state().busy}>
        <legend>{props.label("Microphone")}</legend>
        <Button type="button" onClick={() => void model.devices()}>
          {props.label("List measurement devices")}
        </Button>
        <Show when={state().devices}>
          {(d) => (
            <>
              <label>
                {props.label("Microphone")}{" "}
                <ChoiceSelect
                  value={input()}
                  disabled={props.disabled || state().busy}
                  onChange={(e: string) => setInput(e)}
                  label={[props.label("Microphone"), " "].join("")}
                  options={[
                    { value: String(""), label: ["—"].join("") },
                    ...(d().inputs ?? []).map((v) => ({
                      value: String(v.id),
                      label: [v.name].join(""),
                    })),
                  ]}
                />
              </label>
              <label>
                {props.label("Measurement output")}{" "}
                <ChoiceSelect
                  value={output()}
                  disabled={props.disabled || state().busy}
                  onChange={(e: string) => setOutput(e)}
                  label={[props.label("Measurement output"), " "].join("")}
                  options={[
                    { value: String(""), label: ["—"].join("") },
                    ...(d().outputs ?? []).map((v) => ({
                      value: String(v.id),
                      label: [v.name].join(""),
                    })),
                  ]}
                />
              </label>
              <label>
                {props.label("Microphone channel (from 1)")}{" "}
                <input
                  type="number"
                  min="1"
                  max="8"
                  value={inputChannel() + 1}
                  onChange={(e) => setInputChannel(Number(e.currentTarget.value) - 1)}
                />
              </label>
              <label>
                {props.label("Microphone calibration (optional)")}{" "}
                <input
                  type="file"
                  accept=".txt,.frd"
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0];
                    if (f)
                      void model.calibration(async () => {
                        if (f.size > 256 * 1024)
                          throw Error(props.label("Measurement exceeds 256 KiB."));
                        return f.text();
                      });
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <Button
                type="button"
                disabled={!state().calibration}
                onClick={() => model.clearCalibration()}
              >
                {props.label("Clear microphone calibration")}
              </Button>
              <p>
                {props.label(
                  "Stops music and emits a 4-second test at −30 dBFS peak on the selected speaker. Set a quiet amplifier level first. Requires 48 kHz input and output.",
                )}
              </p>
              <Button
                type="button"
                disabled={!input() || !output()}
                onClick={() =>
                  void model.capture({
                    input: input(),
                    output: output(),
                    input_channel: inputChannel(),
                    output_channel: props.channel,
                  })
                }
              >
                {props.label("Start microphone measurement")}
              </Button>
            </>
          )}
        </Show>
      </fieldset>
      <Show when={state().capturing}>
        <Button type="button" onClick={() => model.cancel()}>
          {props.label("Cancel measurement")}
        </Button>
      </Show>
      <p role="alert">{state().error}</p>
    </section>
  );
}
