// The "Est. source" wording, shared by the results table and the inspector so
// the two never phrase the same estimate differently.
// Pure: no DOM, no Solid.
import { english, missingChecks } from "./inspection/coverage";
import type { Track } from "./inspection/evidence";
import type { SourceBound, SourceEstimate } from "./types";

export interface SourceEstimateView {
  /// Short cell text: "~192 kbps", "MP3/AAC ~192 kbps", "Not tested", "—".
  text: string;
  /// One or two plain sentences for the tooltip.
  tip: string;
  /// The declared bitrate is well above what the bandwidth suggests.
  inflated: boolean;
  /// For sorting: the bound in kbps, full band above everything, none last.
  sortKbps: number | null;
}

const LOSSY_UNTESTED = new Set(["Opus", "Vorbis", "Speex", "Musepack", "MP1", "MP2"]);

/// "~192 kbps", "≥ 320 kbps" or "full band".
export function boundText(bound: SourceBound): string {
  switch (bound.kind) {
    case "at_most":
      return `~${bound.kbps} kbps`;
    case "at_least":
      return `≥ ${bound.kbps} kbps`;
    case "full_band":
      return "full band";
  }
}

function boundSentence(bound: SourceBound): string {
  switch (bound.kind) {
    case "at_most":
      return `In our reference encodes, this bandwidth is typical of about ${bound.kbps} kbps or less.`;
    case "at_least":
      return `This is wider than our reference encodes keep at ${bound.kbps} kbps.`;
    case "full_band":
      return "No lowpass was found, so the bandwidth says nothing about the bitrate.";
  }
}

function sortKbps(bound: SourceBound): number {
  if (bound.kind === "full_band") return 10_000;
  return bound.kind === "at_least" ? bound.kbps + 1 : bound.kbps;
}

const CAVEAT = "Encoders choose their own lowpass, so this is a reason to listen, not proof.";

function fromEstimate(e: SourceEstimate): SourceEstimateView {
  const lossless = e.codec === "MP3 or AAC";
  // "MP3/AAC ~192 kbps", "MP3/AAC, full band"; a lossy file's own codec is
  // already in the Format column.
  const prefix = !lossless ? "" : e.bound.kind === "full_band" ? "MP3/AAC, " : "MP3/AAC ";
  const kHz = (e.cutoff_hz / 1000).toFixed(1);
  const declared =
    e.declared_kbps != null
      ? e.inflated
        ? ` This file declares ${e.declared_kbps} kbps, well above that.`
        : ` This file declares ${e.declared_kbps} kbps.`
      : "";
  const source = lossless
    ? "The transcoding search found an MP3 or AAC lattice; it cannot tell which. "
    : "";
  return {
    text: `${e.inflated ? "⚠ " : ""}${prefix}${boundText(e.bound)}`,
    tip: `${source}The audio stops at ${kHz} kHz. ${boundSentence(e.bound)}${declared} ${CAVEAT}`,
    inflated: e.inflated,
    sortKbps: sortKbps(e.bound),
  };
}

/// What to show for a file's source estimate, including why there is none.
export function sourceEstimateView(f: Track): SourceEstimateView {
  if (f.source_estimate) return fromEstimate(f.source_estimate);
  const none = (text: string, tip: string): SourceEstimateView => ({
    text,
    tip,
    inflated: false,
    sortKbps: null,
  });
  const codec = f.codec ?? "";
  if (f.detections?.lossy && LOSSY_UNTESTED.has(codec))
    return none(
      "Not tested",
      `Not tested: the reference cutoffs cover MP3 and AAC only, not ${codec}.`,
    );
  if (f.detections?.lossy)
    return none(
      "Not tested",
      "Not tested: the reference cutoffs cover stereo MP3 and AAC at 44.1 or 48 kHz.",
    );
  if (missingChecks(f, english).some((check) => check.kind === "unsupported-rate"))
    return none(
      "Not tested",
      "Not tested: the transcoding search covers 32, 44.1 and 48 kHz, so it cannot trace this file to a lossy source.",
    );
  return none("—", "No lossy source was found, so there is no source bitrate to estimate.");
}
