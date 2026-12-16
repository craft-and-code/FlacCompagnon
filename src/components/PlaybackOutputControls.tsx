import { RefreshCw } from "lucide-solid";
import { createMemo } from "solid-js";
// Settings are desired output for the next track; the status is native evidence.
import type { PlaybackDevice, PlaybackOutputSettings, PlaybackTransport } from "../types";
import { IconButton } from "./IconButton";
import "./PlaybackOutputControls.css";
interface Props {
  settings: PlaybackOutputSettings;
  devices: PlaybackDevice[];
  loading: boolean;
  opening: boolean;
  paused: boolean;
  transport: PlaybackTransport | null;
  onChange: (value: PlaybackOutputSettings) => void;
  onRefresh: () => void;
}
export function PlaybackOutputControls(props: Props) {
  const dop = () => props.settings.mode === "dop";
  const missing = createMemo(
    () =>
      props.settings.device_id != null &&
      !props.devices.some((device) => device.id === props.settings.device_id),
  );
  const selectDevice = (value: string) => {
    const deviceId = value || null;
    if (deviceId === props.settings.device_id) return;
    props.onChange({ ...props.settings, device_id: deviceId, dop_compatible: false });
  };
  const deviceOptions = (placeholder: string) => (
    <>
      <option value="" selected={props.settings.device_id == null}>
        {placeholder}
      </option>
      {missing() && (
        <option value={props.settings.device_id ?? ""} selected disabled>
          Saved DAC unavailable
        </option>
      )}
      {/* Bind options too: an asynchronously replaced list must retain the saved DAC. */}
      {props.devices.map((device) => (
        <option value={device.id} selected={device.id === props.settings.device_id}>
          {device.name}
        </option>
      ))}
    </>
  );
  return (
    <div class="playback-output-controls">
      <label>
        Playback output{" "}
        <select
          aria-label="Playback output"
          value={props.settings.mode}
          onInput={(event) =>
            props.onChange({
              ...props.settings,
              mode:
                event.target.value === "dop"
                  ? "dop"
                  : event.target.value === "integer"
                    ? "integer"
                    : "pcm",
            })
          }
        >
          <option value="pcm">PCM (DSD converted)</option>
          <option value="dop">Original DSD (DoP)</option>
          <option value="integer">Original integer PCM (macOS USB)</option>
        </select>
      </label>
      {props.settings.mode !== "pcm" && (
        <>
          <label>
            {dop() ? "DAC" : "Integer output"}{" "}
            <select
              aria-label={dop() ? "DoP DAC" : "Integer PCM output"}
              value={props.settings.device_id ?? ""}
              disabled={props.loading}
              onInput={(event) => selectDevice(event.target.value)}
            >
              {deviceOptions(dop() ? "Select a DoP-compatible DAC" : "Select an explicit output")}
            </select>
          </label>
          <IconButton
            icon={<RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />}
            title={props.loading ? "Reading output devices…" : "Refresh output devices"}
            onClick={props.onRefresh}
            disabled={props.loading}
          />
        </>
      )}
      {dop() && (
        <>
          <label class="playback-output-confirm">
            <input
              type="checkbox"
              checked={props.settings.dop_compatible}
              disabled={!props.settings.device_id}
              onInput={(event) =>
                props.onChange({ ...props.settings, dop_compatible: event.target.checked })
              }
            />
            My DAC supports DoP
          </label>
          <span class="playback-output-note">
            DSF/DFF DSD64/128 only. DoP bypasses software volume; set the DAC level before Play.
          </span>
        </>
      )}
      {props.settings.mode === "integer" && (
        <span>
          Original rate/precision; DSP and software gain are disabled. Device qualification
          remains separate.
        </span>
      )}
      <span class="playback-output-status" role="status">
        {props.opening
          ? "Opening audio…"
          : props.transport?.mode === "dop"
            ? `${props.paused ? "Paused" : "Playing"} original DSD${(props.transport.source_rate / 2822400) * 64} via DoP · ${props.transport.carrier_rate / 1000} kHz carrier`
            : props.transport?.mode === "integer"
              ? `${props.paused ? "Paused" : "Playing"} integer PCM · ${props.transport.source_bits} bit · ${props.transport.source_rate / 1000} kHz`
              : props.transport?.mode === "pcm"
                ? props.paused
                  ? "Paused PCM"
                  : "Playing PCM"
                : "Stopped"}
      </span>
      <span class="playback-output-note">Output changes apply at the next track start.</span>
    </div>
  );
}
