export type Span = { start: number; end: number };
export type Band = { low: number; high: number };
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** Keep the same duration even if the pointer leaves either edge. */
export function windowAt(center: number, width: number, duration: number): Span {
  const size = clamp(width, Math.min(0.004, duration), duration);
  const start = clamp(center - size / 2, 0, duration - size);
  return { start, end: start + size };
}

/** Drag relative to the original grab point, never the moving frame. */
export function pan(initial: Span, anchor: number, current: number, duration: number) {
  return windowAt(
    (initial.start + initial.end) / 2 + current - anchor,
    initial.end - initial.start,
    duration,
  );
}

// Offset log scale so DC stays selectable when switching from linear.
export function frequency(y: number, { low, high }: Band, log: boolean) {
  return log
    ? (low + 20) * Math.pow((high + 20) / (low + 20), 1 - y) - 20
    : high - y * (high - low);
}
export function position(hz: number, { low, high }: Band, log: boolean) {
  return log
    ? 1 - Math.log((hz + 20) / (low + 20)) / Math.log((high + 20) / (low + 20))
    : (high - hz) / (high - low);
}
export function seconds(t: number, digits = 3) {
  const value = Math.round(t * 10 ** digits) / 10 ** digits;
  return (
    Math.floor(value / 60) +
    ":" +
    (value % 60).toFixed(digits).padStart(digits ? digits + 3 : 2, "0")
  );
}
export function hz(value: number) {
  return value >= 1000 ? Number((value / 1000).toFixed(2)) + " kHz" : Math.round(value) + " Hz";
}
export const db = (magnitude: number) =>
  magnitude > 0 ? (20 * Math.log10(magnitude)).toFixed(2) : "−∞";
