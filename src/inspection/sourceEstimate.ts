import type { Track } from "./evidence";

// "Estimated source": for a file already flagged as transcoded, the codec
// whose quantization lattice matched plus the bitrate range its cutoff is
// typical of. Always a range with a confidence, never a single number: the
// same cutoff comes from different encoders and settings, and processing
// after decoding moves it. This only combines measurements the analysis
// already made (the lattice codec and the cutoff).

export interface SourceEstimate {
  codec: string;
  /** Typical bitrate range in kbps, or null when the cutoff says nothing. */
  range: [number, number] | null;
  confidence: "medium" | "low";
}

// Upper cutoff (Hz) and the bitrate range it is typical of. MP3 follows
// LAME's default lowpass; AAC encoders differ more, so its ranges are wider.
const MP3: [number, [number, number]][] = [
  [17_200, [112, 160]],
  [18_000, [128, 192]],
  [19_000, [160, 224]],
  [20_500, [224, 320]],
];
const AAC: [number, [number, number]][] = [
  [16_500, [64, 128]],
  [18_000, [128, 192]],
  [20_000, [192, 256]],
];

export function estimateSource(track: Track): SourceEstimate | null {
  const codec = track.lattice_codec;
  if (!track.detections?.transcoding || !codec) return null;
  // Both lattices matched: the codec is unknown, so no table applies.
  if (codec !== "MP3" && codec !== "AAC") return { codec, range: null, confidence: "low" };
  const cutoff = track.cutoff_hz ?? null;
  const table = codec === "MP3" ? MP3 : AAC;
  const range = cutoff == null ? null : (table.find(([max]) => cutoff <= max)?.[1] ?? null);
  return { codec, range, confidence: range ? "medium" : "low" };
}
