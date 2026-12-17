import { Button } from "@phemios/ui";
import { For } from "solid-js";
import { useLanguage } from "./translation";
import { setSpectrogramSpeed, spectrogramSpeed } from "./spectrogramPrefs";
import "./SpectrogramModes.css";

/** How precisely new tracks are drawn, app-wide. It applies from the next
 * track opened; verdicts and measurements never depend on it. */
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
    </div>
  );
}
