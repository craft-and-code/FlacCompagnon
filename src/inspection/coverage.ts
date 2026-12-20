import { analysisWasRun } from "../format";
import { findings, type Finding, type Track } from "./evidence";
import { seconds } from "./geometry";
import type { Translator } from "./model";

export type MissingCheck = { label: string; detail: string; unsupportedRate?: true };
export const english: Translator = (label) => label;

// The supported codec tables are listed in core/src/transcode/mod.rs.
const LATTICE_RATES = [32_000, 44_100, 48_000];

export function missingChecks(f: Track, t: Translator): MissingCheck[] {
  if (f.error)
    return [
      {
        label: t("Audio analysis", "Analyse audio"),
        detail: t("The file could not be analyzed.", "Le fichier n’a pas pu être analysé."),
      },
    ];

  const checks: MissingCheck[] = [];
  const omitted = (name: string) => !analysisWasRun(f, name);
  if (!f.detections?.lossy) {
    if (omitted("authenticity") || f.detections?.summary === "Not analyzed") {
      checks.push({
        label: t("Authenticity", "Authenticité"),
        detail: t("Authenticity was not analyzed.", "L’authenticité n’a pas été analysée."),
      });
    } else if (f.lattice_score == null && !f.detections?.transcoding) {
      const rate = f.sample_rate;
      checks.push(
        rate && !LATTICE_RATES.includes(rate)
          ? {
              label: t("AAC/MP3 · unsupported rate", "AAC/MP3 · fréquence non prise en charge"),
              unsupportedRate: true,
              detail: t(
                `The AAC/MP3 source check only covers 32, 44.1 and 48 kHz. This file is ${rate / 1000} kHz.`,
                `La recherche de source AAC/MP3 couvre 32, 44,1 et 48 kHz. Ce fichier est à ${rate / 1000} kHz.`,
              ),
            }
          : {
              label: t("AAC/MP3 · no result", "AAC/MP3 · aucun résultat"),
              detail: f.detections?.detail
                ? t(
                    "No AAC/MP3 source check result. ",
                    "Aucun résultat pour la recherche de source AAC/MP3. ",
                  ) + f.detections.detail
                : t(
                    "The report contains no AAC/MP3 source check result.",
                    "Le rapport ne fournit aucun résultat pour la recherche de source AAC/MP3.",
                  ),
            },
      );
    }
  }

  if (f.format.toUpperCase() === "FLAC") {
    const md5 = f.flac_md5?.state;
    if (md5 === "NoSignature") {
      checks.push({
        label: t("MD5 · no signature", "MD5 · signature absente"),
        detail: t(
          "The FLAC file contains no reference MD5 signature.",
          "Le fichier FLAC ne contient aucune signature MD5 de référence.",
        ),
      });
    } else if (!md5 || md5 === "Present" || md5 === "Error") {
      checks.push({
        label: t("MD5 · unverified", "MD5 · non vérifié"),
        detail: t(
          "The report contains no MD5 comparison result.",
          "Le rapport ne fournit aucun résultat de comparaison MD5.",
        ),
      });
    }
  }

  if (omitted("clipping") || !f.clipping)
    checks.push({
      label: t("Clipping / true peak", "Écrêtage / crête vraie"),
      detail: t(
        "Clipping and true peak were not measured.",
        "L’écrêtage et la crête vraie n’ont pas été mesurés.",
      ),
    });

  // Imported, selective reports can also omit individual measurements.
  const optionalChecks = [
    ["bit-depth", t("Effective bit depth", "Précision réelle")],
    ["spectrum", t("Spectrum", "Spectre")],
    ["stereo", t("Stereo", "Stéréo")],
    ["phase", "Phase"],
    ["hf-stereo", t("High-frequency stereo", "Stéréo dans les aigus")],
    ["loudness", t("Loudness", "Sonie")],
    ["dynamics", t("Dynamics", "Dynamique")],
    ["clicks", t("Clicks", "Clics")],
    ["dropouts", t("Dropouts", "Coupures")],
    ["dc-offset", t("DC offset", "Décalage continu")],
    ["fingerprints", t("File fingerprints", "Empreintes du fichier")],
  ];
  for (const [name, label] of optionalChecks) {
    if (omitted(name))
      checks.push({
        label,
        detail: t(`${label} was not measured.`, `${label} · mesure non effectuée.`),
      });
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
  const md5 = f.flac_md5;
  if (md5?.state === "Mismatch") reasons.push(t("FLAC MD5 mismatch", "MD5 FLAC non concordant"));
  if (f.ext_mismatch) reasons.push(t("File extension mismatch", "Extension incohérente"));
  const d = f.detections;
  if (d?.upscaling) reasons.push(t("Lower effective bit depth", "Précision réelle inférieure"));
  if (d?.upsampling) reasons.push(t("Possible upsampling", "Suréchantillonnage possible"));
  if (d?.transcoding) reasons.push(t("Possible AAC or MP3 source", "Source AAC ou MP3 possible"));
  if (f.lossy_bandwidth_hint)
    reasons.push(
      t(
        "Unusually narrow bandwidth for this bitrate",
        "Bande passante inhabituellement étroite pour ce débit",
      ),
    );
  if (f.fake_stereo) reasons.push(t("Identical stereo channels", "Canaux stéréo identiques"));
  return reasons;
}

export function trackWarnings(f: Track, t: Translator): string[] {
  if (f.error) return [f.error];
  const reasons = fileWarnings(f, t);
  if (f.flac_md5?.state === "Error")
    reasons.unshift(t("FLAC MD5 could not be verified", "Impossible de vérifier le MD5 FLAC"));
  return [...reasons, ...signalFindings(f, t).map(signalLabel)];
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
  if (
    analysisWasRun(f, "clipping") &&
    !f.clipping?.clipped &&
    (f.clipping?.true_peak_dbtp ?? 0) > 0
  ) {
    notes.push(t("Peak above 0 dBTP", "Crête au-dessus de 0 dBTP"));
  }
  return notes;
}
