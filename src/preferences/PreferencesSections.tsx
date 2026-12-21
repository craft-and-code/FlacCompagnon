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
import type { useTagPanelMode } from "../components/useTagPanelMode";
import type { useUpdateCheck } from "../components/useUpdateCheck";
import { ALL_CHECKS, type useAnalysisChecks } from "./analysisChecks";
import { CHECK_GROUPS } from "./checkCatalog";
import {
  badgeWhenDone,
  bounceWhenDone,
  chooseNotifyWhenDone,
  notifyWhenDone,
  setBadgeWhenDone,
  setBounceWhenDone,
} from "./scanAlerts";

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
  disabled?: boolean;
}) {
  return (
    <div class="preferences-choice">
      <span>{props.label}</span>
      <ChoiceSelect
        label={props.label}
        value={props.value}
        options={props.options}
        disabled={props.disabled}
        onChange={(value) => {
          const option = props.options.find((item) => item.value === value);
          if (option) props.onChange(option.value);
        }}
      />
    </div>
  );
}

export function AnalysisSection(props: ReturnType<typeof useAnalysisChecks>) {
  const toggle = (name: string, on: boolean) =>
    props.choose(on ? [...props.names(), name] : props.names().filter((n) => n !== name));
  return (
    <>
      <p class="preferences-intro">
        These checks apply to the next analysis. Add checks and analyze the same files again to
        complete their results. Files whose results already cover the selection are reused.
      </p>
      <div class="preferences-presets">
        <Button
          disabled={props.names().length === ALL_CHECKS.length}
          onClick={() => props.choose(ALL_CHECKS)}
        >
          All checks
        </Button>
        <Button
          disabled={
            props.names().length === INTEGRITY_PRESET.length &&
            INTEGRITY_PRESET.every((check) => props.names().includes(check))
          }
          onClick={() => props.choose(INTEGRITY_PRESET)}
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
                    checked={props.names().includes(check.name)}
                    disabled={props.names().length === 1 && props.names()[0] === check.name}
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
        <h4>Appearance</h4>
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
          label="Preview and PNG colours"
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

export function GeneralSection(props: {
  tags: ReturnType<typeof useTagPanelMode>;
  tagModeLocked: () => boolean;
  updates: Pick<ReturnType<typeof useUpdateCheck>, "atStartup" | "setAtStartup">;
}) {
  return (
    <>
      <section class="preferences-card">
        <h4>Tags</h4>
        <Choice
          label="Tag panel opens in"
          value={props.tags.mode()}
          disabled={props.tagModeLocked()}
          options={[
            { value: "edit", label: "Edit (change and save tags)" },
            { value: "view", label: "View (read only)" },
          ]}
          onChange={(mode) => {
            if (!props.tagModeLocked()) props.tags.choose(mode);
          }}
        />
      </section>
      <section class="preferences-card">
        <h4>When a scan finishes in the background</h4>
        <CheckboxRow
          checked={bounceWhenDone()}
          onChange={(ev) => setBounceWhenDone(ev.currentTarget.checked)}
        >
          Bounce the Dock icon once
        </CheckboxRow>
        <CheckboxRow
          checked={badgeWhenDone()}
          onChange={(ev) => setBadgeWhenDone(ev.currentTarget.checked)}
        >
          Show the number of newly imported files on the Dock icon
        </CheckboxRow>
        <CheckboxRow
          checked={notifyWhenDone()}
          onChange={(ev) => {
            const box = ev.currentTarget;
            void chooseNotifyWhenDone(box.checked).then((on) => {
              box.checked = on;
            });
          }}
        >
          Send a system notification (macOS asks for permission)
        </CheckboxRow>
      </section>
      <section class="preferences-card">
        <h4>Updates</h4>
        <CheckboxRow
          checked={props.updates.atStartup()}
          onChange={(ev) => props.updates.setAtStartup(ev.currentTarget.checked)}
        >
          Check for updates when FlacCompagnon starts
        </CheckboxRow>
      </section>
    </>
  );
}
