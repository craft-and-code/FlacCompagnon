import type { Translator } from "./model";
import type { Track } from "./evidence";

// Sample rates the codec-lattice search has tables for; see `core/src/transcode/mod.rs`.
const LATTICE_RATES = [32_000, 44_100, 48_000];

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
    const rate = f.sample_rate;
    reasons.push(
      rate && !LATTICE_RATES.includes(rate)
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
