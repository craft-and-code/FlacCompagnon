import { Activity, X } from "lucide-solid";
import { For, Show, onCleanup, onMount } from "solid-js";
import { bitrateEstimateView } from "../bitrateEstimate";
import { analysisWasRun, audioMimeType, fmtBitrate, fmtMeasurement, fmtPcmEnergy } from "../format";
import { type Track } from "./evidence";
import { useLanguage } from "./translation";
import "./ReportDetails.css";

export type RenderReport = (element: HTMLElement, track: Track) => () => void;

export function ReportDetails(props: {
  track: Track;
  render?: RenderReport;
  showBitrates?: boolean;
  albumLufs?: number | null;
  onMeasureAlbum?: () => void;
  albumTask?: { cancel: () => void; cancelling: boolean };
  measurementsOpen?: boolean;
  onMeasurementsToggle?: (open: boolean) => void;
}) {
  let element!: HTMLDivElement;
  const t = useLanguage(),
    f = props.track;
  const album = f.album_loudness as { measurement?: { integrated_lufs?: number } } | undefined;
  const albumLufs = () => props.albumLufs === undefined ? album?.measurement?.integrated_lufs : props.albumLufs;
  const albumLabel = () => fmtMeasurement(albumLufs(), " LUFS", 2);
  const clippingChecked = analysisWasRun(f, "clipping") && !f.error;
  const clip = clippingChecked ? f.clipping : undefined;
  const range = clippingChecked ? f.pcm_range : undefined;
  // The legacy clipping peak is capped at full scale and can be zero when
  // unmeasured. PCM extrema preserve both real silence and peaks beyond full scale.
  const pcmPeak = range ? Math.max(Math.abs(range.min), Math.abs(range.max))
    : clip && clip.peak > 0 && clip.peak < 1 ? clip.peak : undefined;
  const midSide = f.channels === 2 && analysisWasRun(f, "stereo") && !f.error
    ? f.stereo_mid_side_energy
    : undefined;
  const rows = [
    [t("MIME type", "Type MIME"), (f.error ? undefined : audioMimeType(f.format)) ?? "—"],
    ...(props.showBitrates ? [
      [t("Bitrate", "Débit"), f.error ? "—" : fmtBitrate(f.bitrate_kbps ?? null)],
      [t("Est. bitrate", "Débit estimé"), <EstimatedBitrate track={f} />],
    ] as const : []),
    [t("Mid energy", "Énergie Mid"), fmtPcmEnergy(midSide?.mid)],
    [t("Side energy", "Énergie Side"), fmtPcmEnergy(midSide?.side)],
    [
      t("Album loudness", "Sonie de l’album"),
      <Show when={props.albumTask} keyed fallback={
        <Show when={albumLabel() === "—"} fallback={albumLabel()}>
          <Show when={props.onMeasureAlbum} fallback={t("Not measured", "Non mesurée")}>
            <button type="button" class="link-btn reader-album-action" onClick={() => props.onMeasureAlbum?.()}>
              <Activity size={14} aria-hidden="true" />
              {t("Measure album", "Mesurer l’album")}
            </button>
          </Show>
        </Show>
      }>
        {(task) => (
          <span class="reader-album-progress">
            <span role="status">{task.cancelling ? t("Cancelling…", "Annulation…") : t("Measuring…", "Mesure en cours…")}</span>
            <Show when={!task.cancelling}>
              <button type="button" class="link-btn reader-album-action" onClick={task.cancel}
                aria-label={t("Cancel album measurement", "Annuler la mesure de l’album")}>
                <X size={14} aria-hidden="true" />
                {t("Cancel", "Annuler")}
              </button>
            </Show>
          </span>
        )}
      </Show>,
    ],
    [t("Clipped samples", "Échantillons écrêtés"), fmtMeasurement(clip?.clipped_samples, "", 0)],
    [t("Sample peak", "Crête échantillon"), fmtMeasurement(clip?.peak_dbfs, " dBFS", 3)],
    [t("Raw PCM peak", "Crête PCM brute"), fmtMeasurement(pcmPeak, "", 6)],
    [t("Cutoff / Nyquist", "Coupure / Nyquist"), fmtMeasurement(f.cutoff_ratio, "", 4)],
    [
      t("Minimum correlation", "Corrélation minimale"),
      fmtMeasurement(f.local_phase?.broadband?.minimum_correlation, "", 3),
    ],
    [
      t("High-band side/mid", "Latéral / central dans les aigus"),
      fmtMeasurement(f.high_frequency_stereo?.side_to_mid_db, " dB", 2),
    ],
    [
      t("DC offset per channel", "Décalage continu par canal"),
      Array.isArray(f.dc_offset?.channel_means)
        ? f.dc_offset.channel_means.map((v) => fmtMeasurement(v, "", 5)).join(" / ")
        : "—",
    ],
  ] as const;
  onMount(() => {
    if (!props.render) return;
    const dispose = props.render(element, f);
    onCleanup(dispose);
  });
  return (
    <section class="reader-details">
      <div ref={element} />
      <details
        class="reader-measurements"
        open={props.measurementsOpen}
        onToggle={(event) => props.onMeasurementsToggle?.(event.currentTarget.open)}
      >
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

function EstimatedBitrate(props: { track: Track }) {
  const estimate = () => bitrateEstimateView(props.track);
  return (
    <Show when={!props.track.error && analysisWasRun(props.track, "spectrum")} fallback="—">
      <span class="has-tip" classList={{ "c-warn": estimate().tone === "warn", "c-muted": estimate().tone === "muted" }}
        title={estimate().tip}>{estimate().text}</span>
    </Show>
  );
}
