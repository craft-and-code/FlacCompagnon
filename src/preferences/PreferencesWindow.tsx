import { listen } from "@tauri-apps/api/event";
import { For, Match, Switch, createSignal, onCleanup } from "solid-js";
import { Modal } from "../components/Modal";
import type { SpectrogramColor, SpectrogramSize } from "../types";
import { AnalysisSection, GeneralSection, SpectrogramSection } from "./PreferencesSections";
import "../components/HelpModal.css";
import "./Preferences.css";

const SECTIONS = [
  { id: "analysis", title: "Analysis" },
  { id: "spectrograms", title: "Spectrograms" },
  { id: "general", title: "Tags and updates" },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];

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
      innerClassName="help-inner modal-card"
      title="Settings"
    >
      <div class="help-layout">
        <nav class="help-nav" aria-label="Settings sections">
          <For each={SECTIONS}>
            {(s) => (
              <button
                type="button"
                class="help-nav-item"
                aria-current={s.id === section() ? "page" : undefined}
                onClick={() => setSection(s.id)}
              >
                {s.title}
              </button>
            )}
          </For>
        </nav>
        <article class="help-body prefs-body">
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
        </article>
      </div>
    </Modal>
  );
}
