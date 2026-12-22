import { hz, position, type Band } from "./geometry";

/** Reading guides from the one-file spectrogram (#28). */
export const GUIDES = [
  { hz: 16_000, meaning: "typical of MP3 or AAC around 128 kbps" },
  { hz: 20_000, meaning: "typical of MP3 around 256–320 kbps" },
  { hz: 22_000, meaning: "full CD band (the limit is 22.05 kHz)" },
] as const;

export type FrequencyMark = { hz: number; label: string; top: number };

export function guideMarks(band: Band, log: boolean): FrequencyMark[] {
  return GUIDES.filter((guide) => guide.hz > band.low && guide.hz < band.high).map((guide) => ({
    hz: guide.hz,
    label: hz(guide.hz),
    top: position(guide.hz, band, log),
  }));
}
