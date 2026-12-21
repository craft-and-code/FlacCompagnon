import { AudioWaveform, ListChecks, Tags } from "lucide-solid";
import { listen } from "@tauri-apps/api/event";
import { Match, Show, Switch, createSignal, onCleanup } from "solid-js";
import { Modal } from "../components/Modal";
import type { SpectrogramColor, SpectrogramSize } from "../types";
import { AnalysisSection, GeneralSection, SpectrogramSection } from "./PreferencesSections";
import { PreferencesTabs } from "./PreferencesTabs";
import "./Preferences.css";

const SECTIONS = [
  { id: "analysis", title: "Analysis", icon: ListChecks },
  { id: "spectrograms", title: "Spectrograms", icon: AudioWaveform },
  { id: "general", title: "Tags and updates", icon: Tags },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];
const PANEL_ID = "preferences-panel";

/** Tools › Settings…: the app's choices in one place. Every change applies
 * at once and is remembered; there is nothing to save or cancel. */
export function PreferencesWindow(props: {
  spectrogram: {
    size: SpectrogramSize;
    color: SpectrogramColor;
    setSize: (size: SpectrogramSize) => void;
    setColor: (color: SpectrogramColor) => void;
  };
}) {
  const [section, setSection] = createSignal<SectionId | null>(null);
  const unlisten = listen<string>("menu://action", (e) => {
    if (e.payload === "preferences") setSection((s) => s ?? "analysis");
  });
  onCleanup(() => void unlisten.then((f) => f()));
  return (
    <Modal
      open={section() !== null}
      onClose={() => setSection(null)}
      innerClassName="preferences-inner modal-card"
      title="Settings"
    >
      <Show when={section()}>
        {(current) => (
          <div class="preferences-layout">
            <PreferencesTabs
              items={SECTIONS}
              active={current()}
              onActivate={setSection}
              panelId={PANEL_ID}
            />
            <div
              class="preferences-body"
              id={PANEL_ID}
              role="tabpanel"
              aria-labelledby={`${PANEL_ID}-tab-${current()}`}
            >
              <Switch>
                <Match when={section() === "analysis"}>
                  <AnalysisSection />
                </Match>
                <Match when={section() === "spectrograms"}>
                  <SpectrogramSection
                    size={props.spectrogram.size}
                    color={props.spectrogram.color}
                    onSize={props.spectrogram.setSize}
                    onColor={props.spectrogram.setColor}
                  />
                </Match>
                <Match when={section() === "general"}>
                  <GeneralSection />
                </Match>
              </Switch>
            </div>
          </div>
        )}
      </Show>
    </Modal>
  );
}
