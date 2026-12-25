// The "Est. bitrate" wording, shared by the results table and the inspector so
// the two never phrase the same estimate differently.
// Pure: no DOM, no Solid.
import { fmtBitrate } from "./format";
import type { Track } from "./inspection/evidence";
import type { BitrateEstimate } from "./types";

export interface BitrateEstimateView {
  /// Short cell text: "320 kbps", "⚠ 192 kbps" or "—".
  text: string;
  /// One or two plain sentences for the tooltip.
  tip: string;
  /// Whether the number contradicts the file, merely repeats its bitrate
  /// without a check behind it, or is a plain result.
  tone: "warn" | "muted" | "plain";
}

const CAVEAT = "Encoders choose their own lowpass, so this is a reason to listen, not proof.";

/// Codecs with reference encodes, per `core::analysis::bitrate_estimate`.
const REFERENCED = ["MP3", "AAC", "Vorbis"];

function untestedReason(f: Track): string {
  const codec = f.codec ?? "This codec";
  if (f.cutoff_hz === 0) return "The track is silent.";
  if (codec === "Opus") return "Opus keeps the same bandwidth from about 64 kbps up.";
  if (f.detections?.lossy && !REFERENCED.includes(codec))
    return `${codec} has no reference encodes to compare with.`;
  if (f.format.startsWith("DSD")) return "The check does not apply to DSD.";
  if (f.channels !== 2) return "The reference encodes are stereo.";
  // The edge is measured on every decoded PCM file, so a missing one means
  // the row predates it.
  if (!f.band_edge)
    return "This result comes from an older version: analyze the file again to estimate its bitrate.";
  return `The reference encodes do not cover ${(f.sample_rate ?? 0) / 1000} kHz.`;
}

/// What to show for a file's estimated bitrate, and why.
export function bitrateEstimateView(f: Track): BitrateEstimateView {
  const estimate = f.bitrate_estimate;
  const unavailable: BitrateEstimateView = {
    text: "—", tip: "No bitrate estimate is available. Run the spectral cutoff check to measure it.", tone: "muted",
  };
  if (!estimate || !Number.isFinite(estimate.kbps) || estimate.kbps <= 0) return unavailable;
  const text = fmtBitrate(estimate.kbps);
  switch (estimate.basis) {
    case "consistent":
      return {
        text,
        tip: "Same as Bitrate: nothing in the bandwidth suggests a lower one. This is not a separate measurement.",
        tone: "plain",
      };
    case "untested":
      return { text, tip: `Same as Bitrate, not tested. ${untestedReason(f)}`, tone: "muted" };
    case "lower_unconfirmed":
      return {
        text,
        tip: `${lowpassSentence(estimate)} No codec trace confirms a lossy source: a filter in the recording can do the same.`,
        tone: "plain",
      };
    case "lower":
      return { text: `⚠ ${text}`, tip: lowerTip(f, estimate), tone: "warn" };
    default:
      return unavailable;
  }
}

function lowpassSentence(estimate: BitrateEstimate): string {
  const kHz = ((estimate.lowpass_hz ?? 0) / 1000).toFixed(1);
  return `The audio stops abruptly at ${kHz} kHz, typical of an encode at about ${fmtBitrate(estimate.kbps)} or less.`;
}

function lowerTip(f: Track, estimate: BitrateEstimate): string {
  if (f.detections?.lossy)
    return `${lowpassSentence(estimate)} This file uses ${fmtBitrate(f.bitrate_kbps ?? null)}, so it was probably made from a lower-quality one. ${CAVEAT}`;
  const found =
    "This lossless file carries the trace of an MP3 or AAC encode; the search cannot tell which.";
  return estimate.lowpass_hz == null
    ? `${found} Its bandwidth does not narrow the bitrate down, so this is the most such a source is worth.`
    : `${found} ${lowpassSentence(estimate)} ${CAVEAT}`;
}
