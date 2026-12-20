import { For } from "solid-js";
// The sections of the Settings window. Each control sets the same
// app-wide value as its other place in the app (a menu, the inspector's
// toolbar, the tag panel's switch, the update window), so both always agree.
import {
  setSpectrogramLoad,
  setSpectrogramSpeed,
  spectrogramLoad,
  spectrogramSpeed,
} from "../inspection/spectrogramPrefs";
import { SPECTROGRAM_COLORS } from "../spectrogramColors";
import type { SpectrogramColor, SpectrogramSize } from "../types";
import { useTagPanelMode } from "../components/useTagPanelMode";
import { checkUpdatesAtStartup, setCheckUpdatesAtStartup } from "../components/useUpdateCheck";
import { ALL_CHECKS, CHECK_GROUPS, analysisChecks, setAnalysisChecks } from "./analysisChecks";

const COLOR_LABELS: Record<SpectrogramColor, string> = {
  green: "Green",
  blue: "Blue",
  amber: "Amber",
  violet: "Violet",
  blue_amber: "Blue / Amber",
  violet_amber: "Violet / Amber",
  blue_violet_amber: "Blue / Violet / Amber",
  legacy_intensity: "Violet / Red / Yellow (legacy FFmpeg)",
};

/** A labelled row of exclusive choices. */
function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset class="pref-choice">
      <legend>{props.label}</legend>
      <For each={props.options}>
        {(option) => (
          <label>
            <input
              type="radio"
              checked={props.value === option.value}
              onInput={() => props.onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        )}
      </For>
    </fieldset>
  );
}

export function AnalysisSection() {
  const toggle = (name: string, on: boolean) =>
    setAnalysisChecks(
      on ? [...analysisChecks(), name] : analysisChecks().filter((n) => n !== name),
    );
  const all = () => analysisChecks().length === ALL_CHECKS.length;
  return (
    <>
      <p class="pref-intro">
        Checks the next analysis runs. Fewer checks finish sooner; a column whose check did not run
        says so in its tooltip, and analyzing the same files again with more checks fills it in.
        Files already in the list are measured again only for what they are missing.
      </p>
      <div class="pref-presets">
        <button
          type="button"
          class="pref-link"
          disabled={all()}
          onClick={() => setAnalysisChecks(ALL_CHECKS)}
        >
          All checks
        </button>
        <button
          type="button"
          class="pref-link"
          onClick={() => setAnalysisChecks(["authenticity", "spectrum", "bit-depth", "flac-md5"])}
        >
          Authenticity and integrity only
        </button>
      </div>
      <For each={CHECK_GROUPS}>
        {(group) => (
          <fieldset class="pref-group">
            <legend>{group.title}</legend>
            <For each={group.checks}>
              {(check) => (
                <label class="pref-check" title={check.hint}>
                  <input
                    type="checkbox"
                    checked={analysisChecks().includes(check.name)}
                    disabled={analysisChecks().length === 1 && analysisChecks()[0] === check.name}
                    onInput={(ev) => toggle(check.name, ev.target.checked)}
                  />
                  <span>{check.label}</span>
                  <small>{check.hint}</small>
                </label>
              )}
            </For>
          </fieldset>
        )}
      </For>
    </>
  );
}

export function SpectrogramSection(props: {
  size: SpectrogramSize;
  color: SpectrogramColor;
  onSize: (size: SpectrogramSize) => void;
  onColor: (color: SpectrogramColor) => void;
}) {
  return (
    <>
      <p class="pref-intro">
        Generate Spectrograms writes one PNG per track; the inspector draws the track you open. The
        same choices are in the Spectrograms menu.
      </p>
      <Choice
        label="PNG size"
        value={props.size}
        options={[
          { value: "half", label: "Standard (1200 × 627)" },
          { value: "full", label: "Large (1800 × 940)" },
        ]}
        onChange={props.onSize}
      />
      <Choice
        label="PNG colours"
        value={props.color}
        options={SPECTROGRAM_COLORS.map((value) => ({ value, label: COLOR_LABELS[value] }))}
        onChange={props.onColor}
      />
      <Choice
        label="Inspector quality"
        value={spectrogramSpeed()}
        options={[
          { value: "normal", label: "Normal (precise)" },
          { value: "fast", label: "Fast (drawn while decoding)" },
        ]}
        onChange={setSpectrogramSpeed}
      />
      <Choice
        label="Inspector loading"
        value={spectrogramLoad()}
        options={[
          { value: "auto", label: "When a row is selected" },
          { value: "click", label: "On click" },
        ]}
        onChange={setSpectrogramLoad}
      />
    </>
  );
}

export function GeneralSection() {
  const tags = useTagPanelMode();
  return (
    <>
      <Choice
        label="Tag panel opens in"
        value={tags.mode()}
        options={[
          { value: "edit", label: "Edit (change and save tags)" },
          { value: "view", label: "View (read only)" },
        ]}
        onChange={tags.choose}
      />
      <fieldset class="pref-group">
        <legend>Updates</legend>
        <label class="pref-check">
          <input
            type="checkbox"
            checked={checkUpdatesAtStartup()}
            onInput={(ev) => setCheckUpdatesAtStartup(ev.target.checked)}
          />
          <span>Check for updates when FlacCompagnon starts</span>
          <small>Asks GitHub once per launch; the window opens only for a newer version.</small>
        </label>
      </fieldset>
    </>
  );
}
