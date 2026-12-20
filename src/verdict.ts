import { detectionLabels } from "./format";
import {
  latticeRateUncovered,
  missingChecks,
  trackNotes,
  trackWarnings,
} from "./inspection/coverage";
import type { Track } from "./inspection/evidence";

/// One answer per file to "can I trust this file?", ordered from worst to best
/// so sorting the column brings the files that need attention to the top.
export const VERDICT_LEVELS = [
  "unreadable",
  "damaged",
  "fake",
  "doubtful",
  "notice",
  "ok",
] as const;
export type VerdictLevel = (typeof VERDICT_LEVELS)[number];
export type Verdict = { level: VerdictLevel; reason: string };

export const VERDICT_LABELS: Record<VerdictLevel, string> = {
  ok: "OK",
  notice: "OK",
  doubtful: "Doubtful",
  fake: "Fake",
  damaged: "Damaged",
  unreadable: "Unreadable",
};

/// What each level means, for the column's tooltip and the legend.
export const VERDICT_MEANINGS: Record<VerdictLevel, string> = {
  ok: "No authenticity or integrity problem found",
  notice:
    "OK, with a small note (for example a peak above 0 dBTP, or a Hi-Res rate the transcoding search cannot check); nothing suggests the file is not genuine",
  doubtful: "Nothing proven wrong, but a warning needs listening or a check gave no result",
  fake: "Likely not what it claims: upscaled, upsampled or transcoded",
  damaged: "The audio does not match the file's own checksum",
  unreadable: "The file could not be analyzed",
};

const english = (text: string) => text;

/// Folds the existing detections into one verdict. It adds no measurement of
/// its own: "Fake" only ever repeats a detection the table already shows, and
/// "Doubtful" is what the inspector calls "Check this track" or a partial
/// analysis, so the column can never disagree with the evidence beside it.
export function verdictOf(f: Track): Verdict {
  if (f.error) return { level: "unreadable", reason: f.error };
  const md5 = f.flac_md5?.state;
  if (md5 === "Mismatch" || md5 === "Error")
    return {
      level: "damaged",
      reason:
        md5 === "Mismatch"
          ? "FLAC MD5 mismatch: the decoded audio differs from the signature stored in the file."
          : "The FLAC MD5 signature could not be verified because decoding failed.",
    };
  const d = f.detections;
  if (d && !d.lossy && (d.upscaling || d.upsampling || d.transcoding))
    return {
      level: "fake",
      reason: `Likely ${detectionLabels(d).join(" and ").toLowerCase()}. ${d.detail}`.trim(),
    };
  // Anything the inspector headlines as "Check this track" (identical stereo
  // channels, a wrong extension, clipping, detector warnings).
  const warnings = trackWarnings(f, english);
  if (warnings.length)
    return { level: "doubtful", reason: `Check this track: ${warnings.join(", ")}.` };
  if (f.lossy_bandwidth_hint)
    return {
      level: "doubtful",
      reason: "Lossy file with a low cutoff for its bitrate; it may come from a lower bitrate.",
    };
  const notes = trackNotes(f, english);
  const ok = (reason: string, gap?: string): Verdict =>
    notes.length || gap
      ? {
          level: "notice",
          reason: [reason, notes.length ? `Note: ${notes.join(", ")}.` : "", gap ?? ""]
            .filter(Boolean)
            .join(" "),
        }
      : { level: "ok", reason };
  if (d?.lossy) return ok("Lossy file, as its format says.");
  const missing = missingChecks(f, english);
  // A Hi-Res file whose only gap is the transcoding search's rate tables is
  // not suspect: nothing ran and found a problem, the check simply has no
  // answer at that rate. It is OK with that as its note.
  if (missing.length === 1 && latticeRateUncovered(f))
    return ok("No authenticity or integrity problem found.", missing[0]);
  // Settings › Analysis can skip checks on purpose. When the ones this
  // verdict is made of still ran (authenticity, and the MD5 of a FLAC), the
  // skipped ones are a note, not a reason to doubt the file.
  const run = f.analyses_run;
  const coversVerdict =
    run?.includes("authenticity") && (f.format !== "FLAC" || run.includes("flac-md5"));
  if (coversVerdict && missing.length === 1)
    return ok("No authenticity or integrity problem found.", missing[0]);
  if (missing.length) return { level: "doubtful", reason: missing.join(" ") };
  if (f.badge?.includes("unverified"))
    return { level: "doubtful", reason: "The container could not be analyzed." };
  return ok(VERDICT_MEANINGS.ok + ".");
}

/// Whether a verdict asks for attention. A note on an OK file does not: it is
/// shown, but the file is not counted among the problems.
export const isProblem = (level: VerdictLevel) => level !== "ok" && level !== "notice";

/// Sort rank: worst first, matching `VERDICT_LEVELS`.
export function verdictRank(f: Track): number {
  return VERDICT_LEVELS.indexOf(verdictOf(f).level);
}
