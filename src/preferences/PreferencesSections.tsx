import { Button, CheckboxRow, ChoiceSelect } from "@phemios/ui";
import { For } from "solid-js";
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
import { ALL_CHECKS, analysisChecks, setAnalysisChecks } from "./analysisChecks";
import { CHECK_GROUPS } from "./checkCatalog";

const INTEGRITY_PRESET = ["authenticity", "spectrum", "bit-depth", "flac-md5"];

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

function Choice<T extends string>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div class="preferences-choice">
      <span>{props.label}</span>
      <ChoiceSelect
        label={props.label}
        value={props.value}
        options={props.options}
        onChange={(value) => {
          const option = props.options.find((item) => item.value === value);
          if (option) props.onChange(option.value);
        }}
      />
    </div>
  );
}

export function AnalysisSection() {
  const toggle = (name: string, on: boolean) =>
    setAnalysisChecks(
      on ? [...analysisChecks(), name] : analysisChecks().filter((n) => n !== name),
    );
  return (
    <>
      <p class="preferences-intro">
        These checks apply to the next analysis. Add checks and analyze the same files again to
        complete their results. Files whose results already cover the selection are reused.
      </p>
      <div class="preferences-presets">
        <Button
          disabled={analysisChecks().length === ALL_CHECKS.length}
          onClick={() => setAnalysisChecks(ALL_CHECKS)}
        >
          All checks
        </Button>
        <Button
          disabled={
            analysisChecks().length === INTEGRITY_PRESET.length &&
            INTEGRITY_PRESET.every((check) => analysisChecks().includes(check))
          }
          onClick={() => setAnalysisChecks(INTEGRITY_PRESET)}
        >
          Authenticity and integrity only
        </Button>
      </div>
      <div class="preferences-cards">
        <For each={CHECK_GROUPS}>
          {(group) => (
            <section class="preferences-card">
              <h4>{group.title}</h4>
              <For each={group.checks}>
                {(check) => (
                  <CheckboxRow
                    aria-label={check.label}
                    labelProps={{ title: check.hint }}
                    checked={analysisChecks().includes(check.name)}
                    disabled={analysisChecks().length === 1 && analysisChecks()[0] === check.name}
                    onChange={(ev) => toggle(check.name, ev.currentTarget.checked)}
                  >
                    {check.label}
                  </CheckboxRow>
                )}
              </For>
            </section>
          )}
        </For>
      </div>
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
      <section class="preferences-card">
        <h4>PNG export</h4>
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
      </section>
      <section class="preferences-card">
        <h4>Analysis preview</h4>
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
          label="Preview loading"
          value={spectrogramLoad()}
          options={[
            { value: "auto", label: "When a row is selected" },
            { value: "click", label: "On click" },
          ]}
          onChange={setSpectrogramLoad}
        />
      </section>
    </>
  );
}

export function GeneralSection() {
  const tags = useTagPanelMode();
  return (
    <>
      <section class="preferences-card">
        <h4>Tags</h4>
        <Choice
          label="Tag panel opens in"
          value={tags.mode()}
          options={[
            { value: "edit", label: "Edit (change and save tags)" },
            { value: "view", label: "View (read only)" },
          ]}
          onChange={tags.choose}
        />
      </section>
      <section class="preferences-card">
        <h4>Updates</h4>
        <CheckboxRow
          checked={checkUpdatesAtStartup()}
          onChange={(ev) => setCheckUpdatesAtStartup(ev.currentTarget.checked)}
        >
          Check for updates when FlacCompagnon starts
        </CheckboxRow>
      </section>
    </>
  );
}
