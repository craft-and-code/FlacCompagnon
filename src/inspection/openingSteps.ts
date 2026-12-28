import type { OpenStage } from "./previewStream";

/** The decoder's stages and the compact preview's optional saved views. */
export type OpenStep =
  | { stage: "waiting" }
  | { stage: "verifying" }
  | OpenStage
  | { stage: "views"; done: number; total: number };

export const OPEN_STEPS = [
  {
    stage: "hashing",
    label: "Read and fingerprint the file",
    detail: "SHA-256 and CRC32 tie the report and saved views to these exact bytes",
  },
  { stage: "counting", label: "Count audio samples", detail: "find the exact length for the time axis" },
  { stage: "decoding", label: "Decode every sample", detail: "" },
  {
    stage: "measuring",
    label: "Measure peaks, clipping and the overview",
    detail: "the same meters as the analysis",
  },
] as const;

/** Position of a step in `OPEN_STEPS`; waiting comes before the first. */
export function stepIndex(step: OpenStep): number {
  if (step.stage === "views") return OPEN_STEPS.length;
  return OPEN_STEPS.findIndex((s) => s.stage === step.stage);
}

/** Share of the track decoded, 0 to 1, or `null` outside decoding. */
export function decodedShare(step: OpenStep): number | null {
  return step.stage === "decoding" ? share(step) : null;
}

/** Share of the current step done, 0 to 1, for the steps that count their
 * way through the file (reading bytes, decoding frames); `null` otherwise. */
export function stepShare(step: OpenStep): number | null {
  return step.stage === "decoding" || step.stage === "hashing" ? share(step) : null;
}

const share = (step: { done: number; total: number }) =>
  Number.isFinite(step.done) && Number.isFinite(step.total) && step.total > 0
    ? Math.max(0, Math.min(1, step.done / step.total))
    : null;

/** Bytes read so far and the read speed, while fingerprinting the file;
 * the speed once a second of reading has gone by. */
export function readRate(step: OpenStep, stepSecs: number) {
  if (step.stage !== "hashing") return null;
  const perSecond = stepSecs >= 1 ? step.done / stepSecs : null;
  const remaining =
    step.total > 0 && perSecond && perSecond > 0 ? Math.max(0, step.total - step.done) / perSecond : null;
  return { done: step.done, total: step.total, perSecond, remaining };
}

/** Decoding speed as a multiple of real time, and the seconds still to go,
 * once enough has been decoded for the rate to mean something. */
export function decodeRate(step: OpenStep, durationSecs: number, elapsedSecs: number) {
  const share = decodedShare(step);
  if (share == null || share < 0.02 || elapsedSecs < 0.3 || !(durationSecs > 0)) return null;
  const speed = (share * durationSecs) / elapsedSecs;
  return { speed, remaining: ((1 - share) * durationSecs) / speed };
}

/** Present-tense label shared by the table preview and the inspector. */
export function openingStageLabel(step: OpenStep): string {
  switch (step.stage) {
    case "waiting":
      return "Starting the decoder";
    case "verifying":
      return "Checking the audio file";
    case "hashing":
      return "Reading the file";
    case "counting":
      return "Counting audio samples";
    case "decoding":
      return "Decoding audio";
    case "measuring":
      return "Measuring peaks and clipping";
    case "views":
      return step.total ? "Loading saved views" : "Opening the view";
  }
}

/** One line for places with room for a single status. */
export function openingLine(step: OpenStep): string {
  const label = openingStageLabel(step);
  if (step.stage === "views" && step.total) return `${label} · ${step.done} / ${step.total}`;
  const progress = stepShare(step);
  return progress == null ? `${label}…` : `${label} · ${Math.floor(progress * 100)}%`;
}
