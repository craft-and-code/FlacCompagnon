// Settings are desired output for the next track; the status is native evidence.
import type { PlaybackDevice, PlaybackOutputSettings, PlaybackTransport } from "../types";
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
export function PlaybackOutputControls({
  settings,
  devices,
  loading,
  opening,
  paused,
  transport,
  onChange,
  onRefresh,
}: Props) {
  const missing =
    settings.device_id != null && !devices.some((device) => device.id === settings.device_id);
  return (
    <div className="playback-output-controls">
      <label>
        Playback output{" "}
        <select
          aria-label="Playback output"
          value={settings.mode}
          onChange={(event) =>
            onChange({ ...settings, mode: event.target.value === "dop" ? "dop" : "pcm" })
          }
        >
          <option value="pcm">PCM (DSD converted)</option>
          <option value="dop">Original DSD (DoP)</option>
        </select>
      </label>
      {settings.mode === "dop" && (
        <>
          <label>
            DAC{" "}
            <select
              aria-label="DoP DAC"
              value={settings.device_id ?? ""}
              disabled={loading}
              onChange={(event) =>
                onChange({
                  ...settings,
                  device_id: event.target.value || null,
                  dop_compatible: false,
                })
              }
            >
              <option value="">Select a DoP-compatible DAC</option>
              {missing && (
                <option value={settings.device_id ?? ""} disabled>
                  Saved DAC unavailable
                </option>
              )}
              {devices.map((device) => (
                <option value={device.id} key={device.id}>
                  {device.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={onRefresh} disabled={loading}>
            {loading ? "Reading devices…" : "Refresh"}
          </button>
          <label className="playback-output-confirm">
            <input
              type="checkbox"
              checked={settings.dop_compatible}
              disabled={!settings.device_id}
              onChange={(event) => onChange({ ...settings, dop_compatible: event.target.checked })}
            />
            My DAC supports DoP
          </label>
          <span className="playback-output-note">
            DSF/DFF DSD64/128 only. DoP bypasses software volume; set the DAC level before Play.
          </span>
        </>
      )}
      <span className="playback-output-status" role="status">
        {opening
          ? "Opening audio…"
          : transport?.mode === "dop"
            ? `${paused ? "Paused" : "Playing"} original DSD${(transport.source_rate / 2_822_400) * 64} via DoP · ${transport.carrier_rate / 1000} kHz carrier`
            : transport?.mode === "pcm"
              ? paused
                ? "Paused PCM"
                : "Playing PCM"
              : "Stopped"}
      </span>
      <span className="playback-output-note">Output changes apply at the next track start.</span>
    </div>
  );
}
