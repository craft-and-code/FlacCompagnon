import { PlaybackDspFeedback } from "./PlaybackDspFeedback";
import { playbackPresets, playbackProfile, applyPlaybackProfile } from "../api";
import { PresetLibrary, ProfileEditor, EqualizerEditor } from "@phemios/ui";
import { Button } from "@phemios/ui";
import { createMemo, createSignal, createEffect, on } from "solid-js";
// Settings are desired output for the next track; the status is native evidence.
import type { PlaybackDevice, PlaybackOutputSettings, PlaybackTransport } from "../types";
import "./PlaybackOutputControls.css";
interface Props {
  requestId?: number | null;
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
  const [application, setApplication] = createSignal("");
  createEffect(
    on(
      () => props.requestId,
      () => setApplication(""),
    ),
  );
  const apply = async (profile: string) => {
    const owner = props.requestId;
    let status: "live_filters" | "next_open" = "next_open";
    if (owner != null && props.transport?.mode === "pcm")
      status = await applyPlaybackProfile(profile, owner);
    if (props.requestId !== owner) throw Error("Playback owner changed during DSP application.");
    props.onChange({ ...props.settings, profile_json: profile });
    setApplication(
      status === "live_filters"
        ? "Filter transition queued. Already buffered audio plays first."
        : "These settings take effect when playback reopens.",
    );
  };
  const missing = createMemo(
    () =>
      props.settings.device_id != null &&
      !props.devices.some((device) => device.id === props.settings.device_id),
  );
  return (
    <div class="playback-output-controls">
      <p>
        For album normalization, select all album tracks before Play. The frozen playback queue
        defines the measured programme.
      </p>
      <p role="status">{application()}</p>
      <PlaybackDspFeedback
        requestId={props.requestId ?? null}
        active={props.transport?.mode === "pcm" && !props.paused && !props.opening}
      />
      <PresetLibrary
        value={props.settings.profile_json}
        disabled={props.opening}
        call={playbackPresets}
        read={() => playbackProfile(props.settings.profile_json ?? null)}
        commit={apply}
      />
      <EqualizerEditor
        scope={props.settings.profile_json ?? "default"}
        disabled={props.opening || props.loading || props.settings.mode !== "pcm"}
        read={() => playbackProfile(props.settings.profile_json ?? null)}
        inspect={(text, rate) => playbackProfile(text, rate)}
        operate={(text, operation) => playbackProfile(text, null, operation)}
        commit={apply}
      />
      <ProfileEditor
        value={props.settings.profile_json}
        disabled={props.opening}
        read={() => playbackProfile(props.settings.profile_json ?? null)}
        validate={(text) => playbackProfile(text)}
        commit={apply}
        clear={() => {
          setApplication("These settings take effect when playback reopens.");
          const next = { ...props.settings };
          delete next.profile_json;
          props.onChange(next);
        }}
      />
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
      {props.settings.mode === "dop" && (
        <>
          <label>
            DAC{" "}
            <select
              aria-label="DoP DAC"
              value={props.settings.device_id ?? ""}
              disabled={props.loading}
              onInput={(event) =>
                props.onChange({
                  ...props.settings,
                  device_id: event.target.value || null,
                  dop_compatible: false,
                })
              }
            >
              <option value="" selected={props.settings.device_id == null}>
                Select a DoP-compatible DAC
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
            </select>
          </label>
          <Button
            type="button"
            class="btn"
            onClick={props.onRefresh}
            disabled={props.loading}
            tone="primary"
          >
            {props.loading ? "Reading devices…" : "Refresh"}
          </Button>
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
        <>
          <label>
            Integer output{" "}
            <select
              aria-label="Integer PCM output"
              value={props.settings.device_id ?? ""}
              onInput={(e) =>
                props.onChange({ ...props.settings, device_id: e.target.value || null })
              }
            >
              <option value="">Select an explicit output</option>
              {props.devices.map((d) => (
                <option value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <Button onClick={props.onRefresh} disabled={props.loading}>
            Refresh
          </Button>
          <span>
            Original rate/precision; DSP and software gain are disabled. Device qualification
            remains separate.
          </span>
        </>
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
      <span class="playback-output-note">
        Compatible filter edits use a short transition. Gain, protection and output changes apply
        when playback reopens.
      </span>
    </div>
  );
}
