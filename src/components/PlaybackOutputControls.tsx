import { RefreshCw } from "lucide-solid";
import { createMemo, createUniqueId } from "solid-js";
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
  const pcm = () => props.settings.mode === "pcm";
  const helpId = createUniqueId();
  const help = () => {
    if (dop())
      return "DSF/DFF DSD64/128 only. DoP bypasses software volume; set the DAC level before Play.";
    if (pcm()) return "Output changes apply at the next track start.";
    return "Original rate/precision; DSP and software gain are disabled. Device qualification remains separate.";
  };
  const playbackStatus = () => {
    if (props.opening) return "Opening audio…";
    const transport = props.transport;
    if (!transport) return "Stopped";
    const verb = props.paused ? "Paused" : "Playing";
    switch (transport.mode) {
      case "dop":
        return `${verb} original DSD${(transport.source_rate / 2822400) * 64} via DoP · ${transport.carrier_rate / 1000} kHz carrier`;
      case "integer":
        return `${verb} integer PCM · ${transport.source_bits} bit · ${transport.source_rate / 1000} kHz`;
      case "pcm":
        return `${verb} PCM`;
    }
  };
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
      <label class="playback-output-mode">
        <span>Playback output</span>
        <select
          aria-label="Playback output"
          title="Output changes apply at the next track start."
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
      <div class="playback-output-device">
        {!pcm() && (
          <>
            <label title={help()}>
              <span>{dop() ? "DAC" : "Integer output"}</span>
              <select
                aria-label={dop() ? "DoP DAC" : "Integer PCM output"}
                aria-describedby={helpId}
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
      </div>
      {dop() && (
        <label class="playback-output-confirm" title={`My DAC supports DoP. ${help()}`}>
          <input
            type="checkbox"
            aria-label="My DAC supports DoP"
            aria-describedby={helpId}
            checked={props.settings.dop_compatible}
            disabled={!props.settings.device_id}
            onInput={(event) =>
              props.onChange({ ...props.settings, dop_compatible: event.target.checked })
            }
          />
          <span>My DAC supports DoP</span>
        </label>
      )}
      <span class="playback-output-status" role="status" title={playbackStatus()}>
        {playbackStatus()}
      </span>
      <span class="playback-output-note" id={helpId} title={help()}>
        {help()}
      </span>
    </div>
  );
}
