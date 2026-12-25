import { createSignal, createMemo, createEffect, onCleanup } from "solid-js";
import * as api from "../api";
import type { InspectionOverview, InspectionEnvelope } from "../types";
import type { AnalysisRequest, Options, Spectrum, Summary } from "./model";
import type { Span } from "./geometry";
import type { SpectrumCache } from "./spectrumCache";

function lane(data: InspectionEnvelope): Summary {
  return {
    min: Float32Array.from(data.min),
    max: Float32Array.from(data.max),
    rms: Float32Array.from(data.rms),
    meanSquare: data.mean_square,
  };
}

export function unpack(buffer: ArrayBuffer, fft: number): Spectrum {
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

/** Share verified transforms across sessions and in-flight work within one decode. */
export function nativeSignalSource(
  id: number,
  info: InspectionOverview,
  cache: SpectrumCache,
  seed?: { request: AnalysisRequest; result: Promise<Spectrum> },
) {
  const key = (request: AnalysisRequest) =>
    JSON.stringify([info.digest, request.start, request.end, request.fft, request.window, request.channel]);
  const pending = new Map<string, Promise<Spectrum>>();
  function compute(request: AnalysisRequest) {
    const idKey = key(request);
    const cached = cache.get(idKey);
    if (cached) return Promise.resolve(cached.spectrum);
    const existing = pending.get(idKey);
    if (existing) return existing;
    const result = api.inspectionSpectrum(id, request)
      .then((data) => {
        const spectrum = unpack(data, request.fft);
        cache.set(idKey, { digest: info.digest, spectrum });
        return spectrum;
      })
      .finally(() => pending.delete(idKey));
    pending.set(idKey, result);
    return result;
  }

  const seedKey = seed && key(seed.request);
  // A Fast preview that stopped short is computed with the regular transform.
  const transform = (request: AnalysisRequest) =>
    seed && key(request) === seedKey ? seed.result.catch(() => compute(request)) : compute(request);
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
  const loadWaveform = (range: Span, { channel, split }: Pick<Options, "channel" | "split">) =>
    api.inspectionWaveform(id, range.start, range.end, channel, split).then((lanes) => lanes.map(lane));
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
          const lanes = await loadWaveform(current, current);
          if (!pending && !closed) setWaves(lanes);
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
  return { overview: () => overview, peaks: () => info.peaks, image, waves, loadWaveform, failed };
}
