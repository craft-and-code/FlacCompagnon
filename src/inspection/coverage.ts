import { analysisWasRun } from "../format";
import { findings, type Finding, type Track } from "./evidence";
import type { Translator } from "./model";

// Sample rates the codec-lattice search has tables for; see `core/src/transcode/mod.rs`.
const LATTICE_RATES = [32_000, 44_100, 48_000];

/// True when the transcoding search did not run only because the track's
/// sample rate has no codec tables (Hi-Res, DSD-converted rates).
export function latticeRateUncovered(f: Track): boolean {
  const rate = f.sample_rate;
  return f.lattice_score == null && f.analyses_run == null && !!rate && !LATTICE_RATES.includes(rate);
}

/// Why a track without warnings is still not a complete clean bill of health.
///
/// "Partial analysis" otherwise reads like a failure. Most often it is not: a
/// Hi-Res or DSD file simply has no codec tables to search, so the transcoding
/// check cannot give an answer either way. Naming the missing check tells the
/// user what the verdict does and does not cover.
export function missingChecks(f: Track, t: Translator): string[] {
  const reasons: string[] = [];
  if (f.analyses_run != null)
    reasons.push(
      t(
        `This report ran only some checks: ${f.analyses_run.join(", ") || "none"}.`,
        `Ce rapport ne contient que certains contrôles : ${f.analyses_run.join(", ") || "aucun"}.`,
      ),
    );
  if (f.detections?.summary === "Not analyzed")
    reasons.push(
      t(
        "The authenticity checks (upscaling, upsampling, transcoding) did not run.",
        "Les contrôles d’authenticité (suréchantillonnage, conversion) n’ont pas été effectués.",
      ),
    );
  if (f.lattice_score == null && f.analyses_run == null) {
    const rate = f.sample_rate ?? 0;
    reasons.push(
      latticeRateUncovered(f)
        ? t(
            `The transcoding search covers 32, 44.1 and 48 kHz only, so this ${rate / 1000} kHz file could not be checked for an AAC or MP3 source.`,
            `La recherche de transcodage couvre seulement 32, 44,1 et 48 kHz : ce fichier à ${rate / 1000} kHz n’a pas pu être vérifié pour une source AAC ou MP3.`,
          )
        : t(
            "The transcoding search did not run, usually because the track is too short or could not be decoded completely.",
            "La recherche de transcodage n’a pas été effectuée, en général parce que la piste est trop courte ou n’a pas pu être décodée entièrement.",
          ),
    );
  }
  if (!f.clipping && f.analyses_run == null)
    reasons.push(
      t(
        "Clipping and true peak were not measured; this report may come from an older version.",
        "Écrêtage et crête vraie non mesurés ; ce rapport vient peut-être d’une ancienne version.",
      ),
    );
  return reasons;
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
