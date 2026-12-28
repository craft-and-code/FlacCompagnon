import {
  analysisWasRun, DIGITAL_SILENCE, isDsdFormat, isDsdHeaderOnly, measuredClipping,
} from "../format";
import { CHECK_GROUPS } from "../preferences/checkCatalog";
import { findings, reportedFlacMd5, signatureLabel, type Finding, type Track } from "./evidence";
import { seconds } from "./geometry";
import type { Translator } from "./model";

// Sample rates the codec-lattice search has tables for; see `core/src/transcode/mod.rs`.
const LATTICE_RATES = [32_000, 44_100, 48_000];

export type MissingCheck = {
  label: string;
  detail: string;
  kind: "skipped" | "unavailable" | "unsupported-rate";
};

export const english: Translator = (label) => label;

const CHECKS = CHECK_GROUPS.flatMap((group) => group.checks);

export function missingChecks(f: Track, t: Translator): MissingCheck[] {
  if (f.error)
    return [
      {
        label: t("Audio analysis", "Analyse audio"),
        detail: t("The file could not be analyzed.", "Le fichier n’a pas pu être analysé."),
        kind: "unavailable",
      },
    ];

  const dsd = isDsdFormat(f.format);
  // A fingerprint-only scan has no decoder metadata to identify the profile.
  const codec = f.codec?.toUpperCase();
  const flac = f.format.toUpperCase() === "FLAC" || codec === "FLAC";
  const lacksIntegerSource =
    f.format.toUpperCase() === "MUSEPACK" ||
    ((codec === "APE" || codec === "WAVPACK") && f.declared_bits == null);
  const checks: MissingCheck[] = [];
  for (const { name, label, labelFr } of CHECKS) {
    if ((name !== "flac-md5" || flac) && !analysisWasRun(f, name)) {
      if (lacksIntegerSource && (name === "authenticity" || name === "bit-depth")) {
        checks.push({
          label: t(label, labelFr),
          detail: t(
            "Unavailable because this audio profile lacks the original integer samples.",
            "Indisponible car ce profil audio ne fournit pas les échantillons entiers d’origine.",
          ),
          kind: "unavailable",
        });
        continue;
      }
      checks.push({
        label: t(label, labelFr),
        detail: t("Not selected for this analysis.", "Non sélectionné pour cette analyse."),
        kind: "skipped",
      });
    }
  }

  if (analysisWasRun(f, "authenticity") && !f.detections?.lossy) {
    if (isDsdHeaderOnly(f)) {
      checks.push({
        label: t("DSD content", "Contenu DSD"),
        detail: t(
          "The DSD header was verified. Content analysis is unavailable for this source profile.",
          "L’en-tête DSD a été vérifié. L’analyse du contenu est indisponible pour ce profil source.",
        ),
        kind: "unavailable",
      });
    } else if (!f.detections || f.detections.summary === "Not analyzed") {
      checks.push({
        label: t("Authenticity", "Authenticité"),
        detail: t(
          "The authenticity check gave no result.",
          "Le contrôle d’authenticité n’a donné aucun résultat.",
        ),
        kind: "unavailable",
      });
    } else if (
      !dsd &&
      f.detections.summary !== DIGITAL_SILENCE &&
      f.lattice_score == null &&
      !f.detections.transcoding
    ) {
      const rate = f.sample_rate;
      checks.push(
        rate && !LATTICE_RATES.includes(rate)
          ? {
              label: t("AAC/MP3 · unsupported rate", "AAC/MP3 · fréquence non prise en charge"),
              detail: t(
                `The AAC/MP3 signature search covers 32, 44.1 and 48 kHz. This file is ${rate / 1000} kHz. This status only applies to that check.`,
                `La recherche de signatures AAC/MP3 couvre 32, 44,1 et 48 kHz. Ce fichier est à ${rate / 1000} kHz. Ce statut concerne uniquement ce contrôle.`,
              ),
              kind: "unsupported-rate",
            }
          : {
              label: t("AAC/MP3 · no result", "AAC/MP3 · aucun résultat"),
              detail: f.detections.detail
                ? t(
                    "No AAC/MP3 source check result. ",
                    "Aucun résultat pour la recherche de source AAC/MP3. ",
                  ) + f.detections.detail
                : t(
                    "The AAC/MP3 source check gave no result. This can happen when a track is too short or cannot be decoded completely.",
                    "La recherche de source AAC/MP3 n’a donné aucun résultat. La piste peut être trop courte ou impossible à décoder entièrement.",
                  ),
              kind: "unavailable",
            },
      );
    }
  }

  if (analysisWasRun(f, "clipping") && !measuredClipping(f))
    checks.push({
      label: t("Clipping / true peak", "Écrêtage / crête vraie"),
      detail: t(
        "Clipping and true peak were not measured. This report may come from an older version.",
        "L’écrêtage et la crête vraie n’ont pas été mesurés. Ce rapport vient peut-être d’une ancienne version.",
      ),
      kind: "unavailable",
    });

  if (flac && analysisWasRun(f, "flac-md5")) {
    const md5 = reportedFlacMd5(f)?.state;
    if (md5 === "NoSignature") {
      checks.push({
        label: t("MD5 · no signature", "MD5 · signature absente"),
        detail: t(
          "The FLAC file contains no reference MD5 signature.",
          "Le fichier FLAC ne contient aucune signature MD5 de référence.",
        ),
        kind: "unavailable",
      });
    } else if (!md5 || md5 === "Present" || md5 === "Error") {
      checks.push({
        label: t("MD5 · unverified", "MD5 · non vérifié"),
        detail: t(
          "The report contains no MD5 comparison result.",
          "Le rapport ne fournit aucun résultat de comparaison MD5.",
        ),
        kind: "unavailable",
      });
    }
  }
  return checks;
}

export function signalFindings(f: Track, t: Translator): Finding[] {
  if (f.error) return [];
  const signal = findings(f, undefined, t).filter(
    (item) =>
      item.warning &&
      item.graph === "waveform" &&
      !item.level &&
      (item.clip || !item.minor || item.click),
  );
  // Show one representative event of each kind; the inspector keeps the full list.
  const firstByTitle = new Map<string, Finding>();
  for (const item of signal) {
    if (!firstByTitle.has(item.title)) firstByTitle.set(item.title, item);
  }
  return [...firstByTitle.values()];
}

export function signalLabel(item: Finding) {
  return item.time == null ? item.title : `${item.title} · ${seconds(item.time)}`;
}

export function fileWarnings(f: Track, t: Translator): string[] {
  if (f.error) return [];
  const reasons: string[] = [];
  const md5 = reportedFlacMd5(f);
  if (md5?.state === "Mismatch") reasons.push(t("FLAC MD5 mismatch", "MD5 FLAC non concordant"));
  if (f.ext_mismatch) reasons.push(t("File extension mismatch", "Extension incohérente"));
  const d = f.detections;
  if (d?.upscaling) reasons.push(t("Lower effective bit depth", "Précision réelle inférieure"));
  if (d?.upsampling) reasons.push(t("Possible upsampling", "Suréchantillonnage possible"));
  if (d?.transcoding)
    reasons.push(signatureLabel(f, t) ?? t("Possible AAC or MP3 source", "Source AAC ou MP3 possible"));
  if (f.lossy_bandwidth_hint || (d?.lossy && f.bitrate_estimate?.basis === "lower"))
    reasons.push(
      t(
        "Unusually narrow bandwidth for this bitrate",
        "Bande passante inhabituellement étroite pour ce débit",
      ),
    );
  if (f.fake_stereo) reasons.push(t("Nearly identical stereo channels", "Canaux stéréo presque identiques"));
  return reasons;
}

export function trackWarnings(f: Track, t: Translator): string[] {
  if (f.error) return [f.error];
  const reasons = fileWarnings(f, t);
  if (reportedFlacMd5(f)?.state === "Error")
    reasons.unshift(t("FLAC MD5 could not be verified", "Impossible de vérifier le MD5 FLAC"));
  return [...reasons, ...signalFindings(f, t).map(signalLabel)];
}

/// The same warnings without their positions, so a report can count them.
export function reportWarnings(f: Track, t: Translator): string[] {
  if (f.error) return [];
  const positioned = new Set(signalFindings(f, t).map(signalLabel));
  return [
    ...trackWarnings(f, t).filter((label) => !positioned.has(label)),
    ...signalFindings(f, t).map((item) => item.title),
  ];
}

export function trackNotes(f: Track, t: Translator): string[] {
  if (f.error) return [];
  const notes = [
    ...new Set(
      findings(f, undefined, t)
        .filter((item) => item.warning && item.minor && !item.click)
        .map((item) => item.title),
    ),
  ];
  const clip = measuredClipping(f);
  if (clip && !clip.clipped && clip.true_peak_dbtp > 0) {
    notes.push(t("Peak above 0 dBTP", "Crête au-dessus de 0 dBTP"));
  }
  return notes;
}
