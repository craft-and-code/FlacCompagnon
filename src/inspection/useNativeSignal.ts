import { createSignal, createMemo, createEffect, onCleanup } from "solid-js";
import * as api from "../api";
import type { InspectionOverview, InspectionEnvelope } from "../types";
import type { AnalysisRequest, Options, Spectrum, Summary } from "./model";
import type { Span } from "./geometry";

function lane(data: InspectionEnvelope): Summary {
  return {
    min: Float32Array.from(data.min),
    max: Float32Array.from(data.max),
    rms: Float32Array.from(data.rms),
  };
}

function unpack(buffer: ArrayBuffer, fft: number): Spectrum {
  const bins = fft / 2 + 1;
  const powers = new Float32Array(buffer);
  const columns = powers.length / bins;
  if (!Number.isInteger(columns) || !columns) throw Error("Incomplete spectrum");
  const mean = new Float32Array(bins);
  for (let i = 0; i < powers.length; i += bins) {
    for (let k = 0; k < bins; k++) mean[k] += powers[i + k] / columns;
  }
  return { powers, bins, columns, mean };
}

/** Share the last transform (including in-flight work) across the table and detail view.
 * Its lifetime is that of the verified native source, never the entire album. */
export function nativeSignalSource(
  id: number,
  info: InspectionOverview,
  seed?: { request: AnalysisRequest; result: Promise<Spectrum> },
) {
  const key = (r: AnalysisRequest) => JSON.stringify([r.start, r.end, r.fft, r.window, r.channel]);
  const compute = (request: AnalysisRequest) =>
    api.inspectionSpectrum(id, request).then((data) => unpack(data, request.fft));
  // A Fast preview that stopped short is computed the usual way instead.
  let last: { key: string; result: Promise<Spectrum> } | undefined = seed && {
    key: key(seed.request),
    result: seed.result.catch(() => compute(seed.request)),
  };
  function transform(request: AnalysisRequest) {
    if (last?.key === key(request)) return last.result;
    const result = compute(request);
    last = { key: key(request), result };
    void result.catch(() => {
      if (last?.result === result) last = undefined;
    });
    return result;
  }
  return (options: () => Options, span: () => Span) =>
    useNativeSignal(id, info, options, span, transform);
}

/** Drag events may outpace a transform. Only run one, then request the last viewport. */
function useNativeSignal(
  id: number,
  info: InspectionOverview,
  options: () => Options,
  span: () => Span,
  transform: (request: AnalysisRequest) => Promise<Spectrum>,
) {
  const [image, setImage] = createSignal<Spectrum>();
  const [waves, setWaves] = createSignal<Summary[]>();
  const [failed, setFailed] = createSignal(false);
  const overview = lane(info.overview);
  const request = createMemo(
    () => {
      const { graph, fft, window, channel, split } = options();
      return graph === "spectrum"
        ? ({ graph, ...span(), fft, window, channel } as const)
        : ({ graph, ...span(), channel, split } as const);
    },
    undefined,
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  let pending: ReturnType<typeof request> | undefined;
  let running = false,
    closed = false;
  async function flush() {
    if (running || closed) return;
    running = true;
    while (pending && !closed) {
      const current: ReturnType<typeof request> = pending;
      pending = undefined;
      try {
        if (current.graph === "spectrum") {
          const result = await transform(current);
          if (!pending && !closed) setImage(result);
        } else {
          const lanes = await api.inspectionWaveform(
            id,
            current.start,
            current.end,
            current.channel,
            current.split,
          );
          if (!pending && !closed) setWaves(lanes.map(lane));
        }
      } catch {
        if (!pending && !closed) setFailed(true);
      }
    }
    running = false;
  }
  let initialized = false;
  createEffect(() => {
    const delay = initialized ? 60 : 0;
    initialized = true;
    pending = request();
    setFailed(false);
    setImage(undefined);
    setWaves(undefined);
    // The initial plot can start immediately. Coalesce subsequent zoom changes.
    const timer = setTimeout(() => void flush(), delay);
    onCleanup(() => clearTimeout(timer));
  });
  onCleanup(() => {
    closed = true;
  });
  return { overview: () => overview, peaks: () => info.peaks, image, waves, failed };
}
