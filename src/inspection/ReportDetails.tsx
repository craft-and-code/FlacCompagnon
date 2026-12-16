import { For, onCleanup, onMount } from "solid-js";
import { analysisWasRun } from "../format";
import { type Track } from "./evidence";
import { useLanguage } from "./translation";
import "./ReportDetails.css";

export type RenderReport = (element: HTMLElement, document: string) => () => void;

export function ReportDetails(props: { track: Track; render?: RenderReport }) {
  let element!: HTMLDivElement;
  const t = useLanguage(),
    f = props.track;
  const number = (value: unknown, digits = 2) =>
    typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—";
  const album = f.album_loudness as { measurement?: { integrated_lufs?: number } } | undefined;
  const clip = analysisWasRun(f, "clipping") && !f.error ? f.clipping : undefined;
  const rows = [
    [
      t("Album loudness", "Sonie de l’album"),
      number(album?.measurement?.integrated_lufs) + " LUFS",
    ],
    [t("Clipped samples", "Échantillons écrêtés"), number(clip?.clipped_samples, 0)],
    [t("Sample peak", "Crête échantillon"), number(clip?.peak_dbfs, 3) + " dBFS"],
    [t("Cutoff / Nyquist", "Coupure / Nyquist"), number(f.cutoff_ratio, 4)],
    [
      t("Minimum correlation", "Corrélation minimale"),
      number(f.local_phase?.broadband?.minimum_correlation, 3),
    ],
    [
      t("High-band side/mid", "Latéral / central dans les aigus"),
      number(f.high_frequency_stereo?.side_to_mid_db) + " dB",
    ],
    [
      t("DC offset per channel", "Décalage continu par canal"),
      Array.isArray(f.dc_offset?.channel_means)
        ? f.dc_offset.channel_means.map((v) => number(v, 5)).join(" / ")
        : "—",
    ],
  ];
  onMount(() => {
    if (!props.render) return;
    const dispose = props.render(element, JSON.stringify(f));
    onCleanup(dispose);
  });
  return (
    <section class="reader-details">
      <div ref={element} />
      <details open={!props.render}>
        <summary>{t("Additional measurements", "Mesures complémentaires")}</summary>
        <dl>
          <For each={rows}>
            {(row) => (
              <div>
                <dt>{row[0]}</dt>
                <dd>{row[1]}</dd>
              </div>
            )}
          </For>
        </dl>
      </details>
      <details>
        <summary>{t("Track report data", "Données du rapport de la piste")}</summary>
        <pre>{JSON.stringify(f, null, 2)}</pre>
      </details>
    </section>
  );
}
