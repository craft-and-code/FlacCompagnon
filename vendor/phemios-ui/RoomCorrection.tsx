import { CheckboxRow } from "./CheckboxRow";
import { ChoiceSelect } from "./ChoiceSelect";
import { createSignal, onCleanup, Show, For } from "solid-js";
import "./RoomCorrection.css";
import { watchRoomPreview } from "./equalizer-lifecycle";
import { measurementForSpeaker, type RoomMeasurement } from "./room-capture";
import { Button } from "./Button";
import { RoomMicrophone } from "./RoomMicrophone";
import { RoomPreview, type RoomPreviewData } from "./RoomPreview";
export interface RoomControls {
  target: Record<string, number>;
  limits: Record<string, [number, number]>;
}
/** Aède performs acquisition, validation and filter fitting; this view retains an unapplied preview. */
export function RoomCorrection(props: {
  document: string;
  controls: RoomControls;
  rate: number;
  disabled: boolean;
  label: (s: string) => string;
  service: (request: Record<string, unknown>) => Promise<string>;
  operation: (request: Record<string, unknown>) => void;
  busy: (busy: boolean) => void;
}) {
  const [target, setTarget] = createSignal({ ...props.controls.target }),
    [measurement, setMeasurement] = createSignal<RoomMeasurement>({
      text: "",
      source: "user_import",
      speaker: null,
    }),
    [channel, setChannel] = createSignal(0),
    [combine, setCombine] = createSignal(false),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal(""),
    [microBusy, setMicroBusy] = createSignal(false),
    [preview, setPreview] = createSignal<RoomPreviewData | null>(null),
    [request, setRequest] = createSignal<Record<string, unknown> | null>(null);
  const text = () => measurement().text,
    source = () => measurement().source;
  let epoch = 0;
  const retire = () => {
    epoch++;
    setBusy(false);
    props.busy(false);
    setPreview(null);
    setRequest(null);
  };
  watchRoomPreview({ document: () => props.document, rate: () => props.rate }, retire);
  onCleanup(retire);
  const changed = () => {
    epoch++;
    setPreview(null);
    setRequest(null);
  };
  const run = async (action: () => Promise<void>) => {
    const owner = ++epoch;
    setBusy(true);
    props.busy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (owner === epoch) setError(String(e));
    } finally {
      if (owner === epoch) {
        setBusy(false);
        props.busy(false);
      }
    }
  };
  const inspect = async () => {
    const owner = epoch,
      operation = {
        action: "room_preview",
        sample_rate: props.rate,
        channel: channel(),
        text: text(),
        source: source(),
        target: target(),
        combine_impulse: combine(),
      };
    const reply = JSON.parse(await props.service(operation)) as { room_preview: RoomPreviewData };
    if (owner === epoch) {
      setPreview(reply.room_preview);
      setRequest(operation);
    }
  };
  const read = async (file: File) => {
    if (file.size > 256 * 1024) throw Error(props.label("Measurement exceeds 256 KiB."));
    const owner = epoch,
      value = await file.text();
    if (owner === epoch) {
      setPreview(null);
      setRequest(null);
      setMeasurement({ text: value, source: "user_import", speaker: null });
    }
  };
  return (
    <details class="effects-editor room-correction">
      <summary>{props.label("Guided room correction")}</summary>
      <p>
        {props.label(
          "Measure one speaker at a time. Preview magnitude correction before applying it. Physical acoustic validation remains necessary.",
        )}
      </p>
      <fieldset disabled={props.disabled || busy() || microBusy()}>
        <legend>{props.label("Measurement")}</legend>
        <label>
          {props.label("Speaker")}{" "}
          <ChoiceSelect
            value={channel()}
            disabled={props.disabled || busy() || microBusy()}
            onChange={(e: string) => {
              changed();
              const next = Number(e);
              setMeasurement(measurementForSpeaker(measurement(), next));
              setChannel(next);
            }}
            label={[props.label("Speaker"), " "].join("")}
            options={[
              { value: String("0"), label: [props.label("Left channel")].join("") },
              { value: String("1"), label: [props.label("Right channel")].join("") },
            ]}
          />
        </label>
        <label>
          {props.label("Import measurement (Hz dB)")}{" "}
          <input
            type="file"
            accept=".txt,.frd"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) void run(() => read(f));
              e.currentTarget.value = "";
            }}
          />
        </label>
        <textarea
          aria-label={props.label("Measurement text")}
          value={text()}
          onInput={(e) => {
            changed();
            setMeasurement({ text: e.currentTarget.value, source: "user_import", speaker: null });
          }}
        />
      </fieldset>
      <RoomMicrophone
        document={props.document}
        disabled={props.disabled || busy()}
        channel={channel()}
        label={props.label}
        service={props.service}
        busy={(b) => {
          setMicroBusy(b);
          props.busy(b);
        }}
        measured={(value, kind, speaker) => {
          changed();
          setMeasurement(measurementForSpeaker({ text: value, source: kind, speaker }, channel()));
        }}
      />
      <fieldset disabled={props.disabled || busy() || microBusy()}>
        <For each={Object.keys(props.controls.target)}>
          {(key) => (
            <label>
              {props.label(key)}{" "}
              <input
                type="number"
                min={props.controls.limits[key]?.[0]}
                max={props.controls.limits[key]?.[1]}
                step={key === "bands" ? 1 : "any"}
                value={target()[key]}
                onChange={(e) => {
                  changed();
                  setTarget({ ...target(), [key]: Number(e.currentTarget.value) });
                }}
              />
            </label>
          )}
        </For>
        <CheckboxRow
          checked={combine()}
          onChange={(e) => {
            changed();
            setCombine(e.currentTarget.checked);
          }}
        >
          {props.label("Combine with existing convolution")}
        </CheckboxRow>
        <Button type="button" disabled={!text().trim()} onClick={() => void run(inspect)}>
          {props.label("Preview room correction")}
        </Button>
      </fieldset>
      <Show when={preview()}>
        {(p) => (
          <>
            <RoomPreview data={p()} label={props.label} />
            <Button
              type="button"
              disabled={props.disabled || busy() || microBusy()}
              onClick={() => {
                const r = request();
                if (r) props.operation(r);
              }}
            >
              {props.label("Use correction in draft")}
            </Button>
          </>
        )}
      </Show>
      <p role="alert">{error()}</p>
    </details>
  );
}
