import { For, createMemo } from "solid-js";
import {
  analysisWasRun, DIGITAL_SILENCE, dynamicRangeBand, measuredClipping, trackLevel, TRUE_PEAK_HEADROOM_DBTP,
} from "../format";
import type { TagSet } from "../types";
import type { Track } from "./evidence";
import type { Translator } from "./model";
import { SourceQuality } from "./SourceQuality";
import { SummaryCard, type SummaryTone } from "./SummaryCard";
import { useLanguage } from "./translation";
import "./TrackSummary.css";

type Reading = {
  label: string;
  detail: string;
  tone: SummaryTone;
  help?: string | undefined;
};

function decibels(value: number, t: Translator, digits: number) {
  return new Intl.NumberFormat(t("en", "fr"), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value) + " dB";
}

function distanceToCeiling(value: number, t: Translator) {
  return value < 0.01 ? t("less than 0.01 dB", "moins de 0,01 dB") : decibels(value, t, 2);
}

function clippingReading(track: Track, t: Translator): Reading | undefined {
  const clip = measuredClipping(track);
  if (!clip) return;
  if (clip.clipped || clip.clip_events > 0) {
    const count = clip.clip_events;
    return {
      label: t("Clipping detected", "Écrêtage détecté"),
      detail: count === 1
        ? t("One passage hits the maximum level.", "Un passage atteint le niveau maximal.")
        : count > 1
          ? t(`${count} passages hit the maximum level.`, `${count} passages atteignent le niveau maximal.`)
          : t("The signal hits the maximum level in successive samples.",
            "Le signal atteint le niveau maximal sur plusieurs échantillons successifs."),
      tone: "notice",
    };
  }
  const peak = clip.true_peak_dbtp;
  const measured = Number.isFinite(peak);
  if (measured && peak > 0) {
    const overshoot = distanceToCeiling(peak, t);
    return {
      label: t("Peaks above the ceiling", "Crêtes au-dessus du plafond"),
      detail: t(`Estimated peaks between samples exceed the ceiling by ${overshoot}.`,
        `Les crêtes estimées entre les échantillons dépassent le plafond de ${overshoot}.`),
      tone: "notice",
    };
  }
  if (clip.clipped_samples > 0) {
    return {
      label: t("Peaks close to the ceiling", "Crêtes proches du plafond"),
      detail: t("Short peaks reach or approach the maximum sample level.",
        "Des crêtes brèves atteignent ou frôlent le niveau maximal des échantillons."),
      tone: "neutral",
    };
  }
  if (!measured && !Number.isFinite(clip.peak_dbfs)) return;

  const label = t("No clipping detected", "Aucun écrêtage détecté");
  if (!measured) {
    return {
      label,
      detail: t("The check covered the stored audio samples.", "Le contrôle a porté sur les échantillons du fichier."),
      tone: "neutral",
    };
  }
  if (peak === 0) {
    return {
      label,
      detail: t("Estimated peaks reach the ceiling.", "Les crêtes estimées atteignent le plafond."),
      tone: "neutral",
    };
  }
  const headroom = distanceToCeiling(-peak, t);
  const comfortable = peak <= TRUE_PEAK_HEADROOM_DBTP;
  return {
    label,
    detail: comfortable
      ? t(`Good headroom, with ${headroom} before the ceiling.`, `Bonne marge de ${headroom} avant le plafond.`)
      : t(`There is ${headroom} of headroom before the ceiling.`, `La marge avant le plafond est de ${headroom}.`),
    tone: comfortable ? "positive" : "neutral",
  };
}

function dynamicsReading(track: Track, t: Translator): Reading | undefined {
  if (!analysisWasRun(track, "dynamics")) return;
  const dr = track.dr_db;
  const band = dynamicRangeBand(dr);
  const crest = trackLevel(track, "crest_factor_db");
  const detail = crest != null
    ? t(`Crest factor of ${decibels(crest, t, 1)} between the highest peak and the overall level.`,
      `Facteur de crête de ${decibels(crest, t, 1)} entre le pic le plus haut et le niveau moyen.`)
    : band && dr != null
      ? t(`DR of ${decibels(dr, t, 1)} across the loud passages.`, `DR de ${decibels(dr, t, 1)} sur les passages forts.`)
      : undefined;
  if (!detail) return;
  return {
    label: band === "good" ? t("Good dynamic range", "Bonne plage dynamique")
      : band === "limited" ? t("Limited dynamic range", "Dynamique resserrée")
      : band === "moderate" ? t("Moderate dynamic range", "Dynamique modérée")
      : t("Peak-to-average contrast", "Contraste des niveaux"),
    detail,
    tone: band === "good" ? "positive" : "neutral",
    help: band ? t("The label uses DR, measured on the loudest passages.",
      "Le libellé repose sur le DR des passages les plus forts.") : undefined,
  };
}

export function TrackSummary(props: { track: Track; tags?: TagSet | null }) {
  const t = useLanguage();
  const readings = createMemo(() => {
    const file = props.track;
    if (file.error || file.detections?.summary === DIGITAL_SILENCE) return [];
    return [clippingReading(file, t), dynamicsReading(file, t)].filter((reading) => reading !== undefined);
  });
  return (
    <ul class="track-summary" role="list" aria-label={t("Track assessment", "Bilan de la piste")}>
      <SourceQuality track={props.track} tags={props.tags ?? null} />
      <For each={readings()}>
        {(reading) => (
          <SummaryCard label={reading.label} tone={reading.tone} help={reading.help}>
            <p>{reading.detail}</p>
          </SummaryCard>
        )}
      </For>
    </ul>
  );
}
