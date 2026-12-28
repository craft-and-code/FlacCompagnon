import { position } from "../inspection/geometry";
import { roundTicks } from "../inspection/RawSpectrogram";
import { guideMarks, type FrequencyMark } from "../inspection/frequencyGuideMarks";

const kHz = (hz: number) => (hz / 1000).toLocaleString("en", { maximumFractionDigits: 1 });

/** Where a frequency sits, as a fraction from the plot's top, for a file sampled at `rate`. */
function top(hz: number, rate: number, log: boolean) {
  return position(hz, { low: 0, high: rate / 2 }, log);
}

/** The guides that fall inside the file's band. */
export function guidesFor(rate: number, log: boolean): FrequencyMark[] {
  return guideMarks({ low: 0, high: rate / 2 }, log);
}

/** Ticks for the scale beside the plot: every 2 kHz at CD rates on a linear
 * axis (coarser for high rates), decades of 1-2-5 on a log axis. */
export function scaleFor(rate: number, log: boolean, compact = false): FrequencyMark[] {
  const nyquist = rate / 2;
  if (!(nyquist > 0)) return [];
  const values = log
    ? [100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000]
    : roundTicks(0, nyquist, compact ? 5 : 12, [1000, 2000, 5000, 10_000, 20_000, 50_000]);
  return values
    .filter((hz) => hz <= nyquist)
    .map((hz) => ({ hz, label: kHz(hz), top: top(hz, rate, log) }));
}
