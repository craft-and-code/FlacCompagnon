export type Span = { start: number; end: number };
export type SpanEdge = keyof Span;
export type Band = { low: number; high: number };
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const MIN_VIEW_SECONDS = 0.004;

export function timeFraction(time: number, span: Span) {
  return (time - span.start) / (span.end - span.start);
}

export function timeAt(fraction: number, span: Span) {
  return span.start + fraction * (span.end - span.start);
}

/** Keep the visible part of an event even when its onset is left of the viewport. */
export function visibleEvent(span: Span, time?: number, length = 0) {
  if (time == null || !Number.isFinite(time)) return;
  const first = timeFraction(time, span);
  const last = timeFraction(time + length, span);
  if (first > 1 || last < 0) return;
  return { first, left: Math.max(0, first), right: Math.min(1, last) };
}

/** Keep the same duration even if the pointer leaves either edge. */
export function windowAt(center: number, width: number, duration: number): Span {
  const size = clamp(width, Math.min(MIN_VIEW_SECONDS, duration), duration);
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

/** Keep the opposite edge fixed and enforce the same minimum as zooming. */
export function resizeSpan(initial: Span, edge: SpanEdge, delta: number, duration: number): Span {
  const minimum = Math.min(MIN_VIEW_SECONDS, duration);
  return edge === "start"
    ? { start: clamp(initial.start + delta, 0, Math.max(0, initial.end - minimum)), end: initial.end }
    : {
        start: initial.start,
        end: clamp(initial.end + delta, Math.min(initial.start + minimum, duration), duration),
      };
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
