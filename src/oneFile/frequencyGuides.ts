import { position } from "../inspection/geometry";
import { roundTicks } from "../inspection/RawSpectrogram";

// Reference marks for reading a spectrogram's top edge at a glance. They are
// landmarks only: where a lossy encoder's low-pass usually sits, not a test.

/** Horizontal guides, with what a cutoff there usually means. */
export const GUIDES = [
  { hz: 16_000, meaning: "typical of MP3 or AAC around 128 kbps" },
  { hz: 20_000, meaning: "typical of MP3 around 256–320 kbps" },
  { hz: 22_000, meaning: "full CD band (the limit is 22.05 kHz)" },
] as const;

export type Mark = { hz: number; label: string; top: number };

const kHz = (hz: number) => (hz / 1000).toLocaleString("en", { maximumFractionDigits: 1 });

/** Where a frequency sits, as a fraction from the plot's top, for a file sampled at `rate`. */
function top(hz: number, rate: number, log: boolean) {
  return position(hz, { low: 0, high: rate / 2 }, log);
}

/** The guides that fall inside the file's band. */
export function guidesFor(rate: number, log: boolean): Mark[] {
  return GUIDES.filter((g) => g.hz < rate / 2).map((g) => ({
    hz: g.hz,
    label: `${kHz(g.hz)} kHz`,
    top: top(g.hz, rate, log),
  }));
}

/** Ticks for the scale beside the plot: every 2 kHz at CD rates on a linear
 * axis (coarser for high rates), decades of 1-2-5 on a log axis. */
export function scaleFor(rate: number, log: boolean): Mark[] {
  const nyquist = rate / 2;
  if (!(nyquist > 0)) return [];
  const values = log
    ? [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]
    : roundTicks(0, nyquist, 12, [1000, 2000, 5000, 10_000, 20_000, 50_000]);
  return values
    .filter((hz) => hz <= nyquist)
    .map((hz) => ({ hz, label: kHz(hz), top: top(hz, rate, log) }));
}
