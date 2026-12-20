import type { OpenStage } from "./previewStream";

/** Where opening a track for the inspector stands: Rust's own stages, then
 * the saved views the webview reads back once the track is decoded. */
export type OpenStep =
  | { stage: "waiting" }
  | OpenStage
  | { stage: "views"; done: number; total: number };

export const OPEN_STEPS = [
  {
    stage: "hashing",
    label: "Read and fingerprint the file",
    detail: "SHA-256 and CRC32 tie the report and saved views to these exact bytes",
  },
  { stage: "decoding", label: "Decode every sample", detail: "" },
  {
    stage: "measuring",
    label: "Measure peaks, clipping and the overview",
    detail: "the same meters as the analysis",
  },
  { stage: "views", label: "Load saved views", detail: "images from spectrograms/" },
] as const;

/** Position of a step in `OPEN_STEPS`; waiting comes before the first. */
export function stepIndex(step: OpenStep): number {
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
  step.total > 0 ? Math.min(1, step.done / step.total) : 0;

/** Bytes read so far and the read speed, while fingerprinting the file;
 * the speed once a second of reading has gone by. */
export function readRate(step: OpenStep, stepSecs: number) {
  if (step.stage !== "hashing") return null;
  const perSecond = stepSecs >= 1 ? step.done / stepSecs : null;
  const remaining =
    perSecond && perSecond > 0 ? (step.total - step.done) / perSecond : null;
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

/** One line for places with room for a single status. */
export function openingLine(step: OpenStep): string {
  switch (step.stage) {
    case "waiting":
      return "Starting the decoder…";
    case "hashing":
      return step.total
        ? `Reading the file · ${Math.floor((stepShare(step) ?? 0) * 100)}%`
        : "Reading the file…";
    case "decoding":
      return `Decoding audio · ${Math.floor((decodedShare(step) ?? 0) * 100)}%`;
    case "measuring":
      return "Measuring peaks and clipping…";
    case "views":
      return step.total ? `Loading saved views · ${step.done} / ${step.total}` : "Opening the view…";
  }
}
