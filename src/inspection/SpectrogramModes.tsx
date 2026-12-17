import { Button } from "@phemios/ui";
import { For } from "solid-js";
import { useLanguage } from "./translation";
import {
  setSpectrogramLoad,
  setSpectrogramSpeed,
  spectrogramLoad,
  spectrogramSpeed,
} from "./spectrogramPrefs";
import "./SpectrogramModes.css";

/** Two app-wide choices: how precisely new tracks are drawn, and whether
 * selecting a row loads its spectrogram by itself. Both apply from the next
 * track opened; verdicts and measurements never depend on them. */
export function SpectrogramModes() {
  const t = useLanguage();
  const group = <T extends string>(
    label: string,
    value: () => T,
    choose: (next: T) => void,
    choices: { value: T; text: string; hint: string }[],
  ) => (
    <div class="spectrogram-modes-group" role="group" aria-label={label}>
      <span>{label}</span>
      <For each={choices}>
        {(choice) => (
          <Button
            aria-pressed={value() === choice.value}
            title={choice.hint}
            onClick={() => choose(choice.value)}
          >
            {choice.text}
          </Button>
        )}
      </For>
    </div>
  );
  return (
    <div class="spectrogram-modes">
      {group(t("Quality", "Qualité"), spectrogramSpeed, setSpectrogramSpeed, [
        {
          value: "fast",
          text: t("Fast", "Rapide"),
          hint: t(
            "Draw the whole track while it is decoded: 2048-point FFT, no overlap. From the next track.",
            "Dessiner toute la piste pendant le décodage : FFT de 2048 points, sans chevauchement. À partir de la piste suivante.",
          ),
        },
        {
          value: "normal",
          text: t("Normal", "Normale"),
          hint: t(
            "Overlapping 4096-point FFT after decoding: slower, finer detail.",
            "FFT de 4096 points avec chevauchement après le décodage : plus lent, plus fin.",
          ),
        },
      ])}
      {group(t("Load", "Chargement"), spectrogramLoad, setSpectrogramLoad, [
        {
          value: "auto",
          text: t("Automatically", "Automatique"),
          hint: t(
            "Selecting a row loads its spectrogram.",
            "Sélectionner une ligne charge son spectrogramme.",
          ),
        },
        {
          value: "click",
          text: t("On click", "Au clic"),
          hint: t(
            "Selecting a row waits for Load spectrogram, saving work on long lists.",
            "Sélectionner une ligne attend « Charger le spectrogramme », pour les longues listes.",
          ),
        },
      ])}
    </div>
  );
}
