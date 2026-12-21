import { analysisWasRun } from "../format";
import { CHECK_GROUPS } from "../preferences/checkCatalog";
import { findings, type Finding, type Track } from "./evidence";
import type { Translator } from "./model";

// Sample rates the codec-lattice search has tables for; see `core/src/transcode/mod.rs`.
const LATTICE_RATES = [32_000, 44_100, 48_000];

export type MissingCheck = {
  label: string;
  detail: string;
  kind: "skipped" | "unavailable" | "unsupported-rate";
};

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

  const flac = f.format.toUpperCase() === "FLAC";
  const checks: MissingCheck[] = [];
  for (const { name, label, labelFr } of CHECKS) {
    if ((name !== "flac-md5" || flac) && !analysisWasRun(f, name)) {
      checks.push({
        label: t(label, labelFr),
        detail: t("Not selected for this analysis.", "Non sélectionné pour cette analyse."),
        kind: "skipped",
      });
    }
  }

  if (analysisWasRun(f, "authenticity") && !f.detections?.lossy) {
    if (!f.detections || f.detections.summary === "Not analyzed") {
      checks.push({
        label: t("Authenticity", "Authenticité"),
        detail: t(
          "The authenticity check gave no result.",
          "Le contrôle d’authenticité n’a donné aucun résultat.",
        ),
        kind: "unavailable",
      });
    } else if (f.lattice_score == null && !f.detections.transcoding) {
      const rate = f.sample_rate;
      checks.push(
        rate && !LATTICE_RATES.includes(rate)
          ? {
              label: t("AAC/MP3 · unsupported rate", "AAC/MP3 · fréquence non prise en charge"),
              detail: t(
                `The AAC/MP3 source check only covers 32, 44.1 and 48 kHz. This file is ${rate / 1000} kHz.`,
                `La recherche de source AAC/MP3 couvre 32, 44,1 et 48 kHz. Ce fichier est à ${rate / 1000} kHz.`,
              ),
              kind: "unsupported-rate",
            }
          : {
              label: t("AAC/MP3 · no result", "AAC/MP3 · aucun résultat"),
              detail: t(
                "The AAC/MP3 source check gave no result. This can happen when a track is too short or cannot be decoded completely.",
                "La recherche de source AAC/MP3 n’a donné aucun résultat. La piste peut être trop courte ou impossible à décoder entièrement.",
              ),
              kind: "unavailable",
            },
      );
    }
  }

  if (analysisWasRun(f, "clipping") && !f.clipping)
    checks.push({
      label: t("Clipping / true peak", "Écrêtage / crête vraie"),
      detail: t(
        "Clipping and true peak were not measured. This report may come from an older version.",
        "L’écrêtage et la crête vraie n’ont pas été mesurés. Ce rapport vient peut-être d’une ancienne version.",
      ),
      kind: "unavailable",
    });

  if (flac && analysisWasRun(f, "flac-md5")) {
    const md5 = f.flac_md5?.state;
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

/// What the inspector headlines as "Check this track", in one place so the
/// table's Verdict column and the inspector can never disagree about a file.
///
/// An MP3 or AAC being lossy is what its format says, not an alert: the
/// "Lossy encoding" finding stays in the findings list, but only a lossless
/// file that turns out lossy (a transcode) headlines it. Mastering remarks
/// are left to `trackNotes`.
export function trackWarnings(f: Track, t: Translator): string[] {
  const declaredLossy = !!f.detections?.lossy && !f.detections.transcoding;
  const lossyTitle = t("Lossy encoding", "Compression avec perte");
  const warnings = titles(
    f,
    t,
    (item) => !item.minor && !(declaredLossy && item.title === lossyTitle),
  );
  if (f.ext_mismatch) warnings.unshift(t("File extension mismatch", "Extension incohérente"));
  if (f.fake_stereo) warnings.push(t("Identical stereo channels", "Canaux stéréo identiques"));
  if (["Mismatch", "Error"].includes(f.flac_md5?.state ?? ""))
    warnings.unshift(t("File integrity", "Intégrité du fichier"));
  return warnings;
}

/// Small findings about how the track was mastered or produced (a peak above
/// 0 dBTP, a possible click, a narrow or phase-shifted image). Common on commercial releases and no sign the file is not what it
/// claims, so they mark an OK verdict with a note instead of making it Doubtful.
export function trackNotes(f: Track, t: Translator): string[] {
  const notes = titles(f, t, (item) => !!item.minor);
  if (
    analysisWasRun(f, "clipping") &&
    !f.clipping?.clipped &&
    (f.clipping?.true_peak_dbtp ?? 0) > 0
  )
    notes.push(t("Peak above 0 dBTP", "Crête au-dessus de 0 dBTP"));
  return notes;
}

function titles(f: Track, t: Translator, keep: (item: Finding) => boolean): string[] {
  return [
    ...new Set(
      findings(f, undefined, t)
        .filter((item) => item.warning && keep(item))
        .map((item) => item.title),
    ),
  ];
}
