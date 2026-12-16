import { For, Show } from "solid-js";
import { SelectField } from "./SelectField";
import { fftSizes, windows, palettes, type Options } from "./model";
import { useLanguage } from "./translation";
import "./Settings.css";

export function Settings(props: {
  options: Options;
  rate: number;
  update: (patch: Partial<Options>) => void;
}) {
  const t = useLanguage(),
    o = () => props.options;
  const colors = {
    green: t("Green", "Vert"),
    blue: t("Blue", "Bleu"),
    amber: t("Amber", "Ambre"),
    violet: t("Violet", "Violet"),
    blue_amber: t("Blue–amber", "Bleu-ambre"),
    violet_amber: t("Violet–amber", "Violet-ambre"),
    blue_violet_amber: t("Blue–violet–amber", "Bleu-violet-ambre"),
    legacy_intensity: t("Intensity", "Intensité"),
    mono: "Mono",
  };
  return (
    <div class="inspect-settings">
      <Show
        when={o().graph === "spectrum"}
        fallback={
          <>
            <For each={["split", "rms", "peaks"] as const}>
              {(key) => (
                <label>
                  <input
                    type="checkbox"
                    checked={o()[key]}
                    disabled={key === "split" && o().channel !== "mix"}
                    onChange={(e) => props.update({ [key]: e.currentTarget.checked })}
                  />
                  {
                    {
                      split: t("Split L/R", "Séparer G/D"),
                      rms: t("RMS level", "Énergie RMS"),
                      peaks: t("Peaks", "Crêtes"),
                    }[key]
                  }
                </label>
              )}
            </For>
            <SelectField
              label={t("Display gain", "Gain visuel")}
              value={o().gain}
              choices={[1, 2, 4, 8]}
              format={(v) => "×" + v}
              onSelect={(gain) => props.update({ gain })}
            />
          </>
        }
      >
        <SelectField
          label={t("FFT size", "Taille FFT")}
          value={o().fft}
          choices={fftSizes}
          onSelect={(fft) => props.update({ fft })}
        />
        <SelectField
          label={t("Window", "Fenêtre")}
          value={o().window}
          choices={windows}
          onSelect={(window) => props.update({ window })}
        />
        <SelectField
          label={t("Palette", "Palette")}
          value={o().palette}
          choices={palettes}
          format={(v) => colors[v]}
          onSelect={(palette) => props.update({ palette })}
        />
        <SelectField
          label={t("Frequency scale", "Échelle de fréquence")}
          value={o().log ? "log" : "linear"}
          choices={["linear", "log"]}
          format={(v) =>
            v === "log" ? t("Logarithmic", "Logarithmique") : t("Linear", "Linéaire")
          }
          onSelect={(v) => props.update({ log: v === "log" })}
        />
        <For each={["floor", "ceiling"] as const}>
          {(key) => (
            <label>
              {key === "floor" ? "Minimum" : "Maximum"} · {o()[key]} dBFS
              <input
                type="range"
                min={key === "floor" ? -150 : Math.max(-60, o().floor + 10)}
                max={key === "floor" ? Math.min(-30, o().ceiling - 10) : 0}
                step={5}
                value={o()[key]}
                onInput={(e) => props.update({ [key]: e.currentTarget.valueAsNumber })}
              />
            </label>
          )}
        </For>
        <small>
          Δf {(props.rate / o().fft).toFixed(2)} Hz · {((o().fft * 1000) / props.rate).toFixed(1)}{" "}
          ms
        </small>
      </Show>
    </div>
  );
}
