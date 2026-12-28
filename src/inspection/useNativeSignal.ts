import { createSignal, createMemo, createEffect, onCleanup } from "solid-js";
import * as api from "../api";
import type { InspectionOverview, InspectionEnvelope } from "../types";
import type { AnalysisRequest, Options, Spectrum, Summary } from "./model";
import type { Span } from "./geometry";
import { spectrumKey, type SpectrumCache } from "./spectrumCache";

import { reuseSpectrum, transformSpectrum, type TransformJob } from "./transformSpectrum";
import { FAST_FFT, openingSpectrumRequest } from "./spectrogramPrefs";

function lane(data: InspectionEnvelope): Summary {
  return {
    min: Float32Array.from(data.min),
    max: Float32Array.from(data.max),
    rms: Float32Array.from(data.rms),
    meanSquare: data.mean_square,
  };
}

/** Share verified transforms across sessions and in-flight work within one decode. */
export function nativeSignalSource(
  id: number,
  path: string,
  info: InspectionOverview,
  cache: SpectrumCache,
  fast: boolean,
  seed?: { request: AnalysisRequest; result: Spectrum },
) {
  const pending = new Map<string, TransformJob>();
  const normalOpeningKey = spectrumKey(info.digest, openingSpectrumRequest(info.duration, false), false);
  const fastOpeningKey = spectrumKey(info.digest, openingSpectrumRequest(info.duration, true), true);
  const seedKey = seed && spectrumKey(info.digest, seed.request, fast);
  function rememberOpening(key: string) {
    if (key === normalOpeningKey || key === fastOpeningKey) {
      cache.rememberOpening(path, key === fastOpeningKey, key);
    }
  }
  function transform(request: AnalysisRequest): TransformJob {
    const quick = fast && request.fft === FAST_FFT && request.start === 0 && request.end === info.duration
      && request.window === "Hann";
    const cacheKey = spectrumKey(info.digest, request, quick);
    if (seed && cacheKey === seedKey) return reuseSpectrum(id, seed.result);
    const cached = cache.get(cacheKey);
    if (cached) {
      const verified = reuseSpectrum(id, cached.spectrum);
      void verified.result.then(() => rememberOpening(cacheKey), () => {});
      return verified;
    }
    const existing = pending.get(cacheKey);
    if (existing) return existing;
    const job = transformSpectrum(id, request, quick);
    pending.set(cacheKey, job);
    void job.result.then(
      (spectrum) => {
        cache.set(cacheKey, { digest: info.digest, spectrum });
        rememberOpening(cacheKey);
      },
      () => {},
    ).finally(() => pending.delete(cacheKey));
    return job;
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
  transform: (request: AnalysisRequest) => TransformJob,
) {
  const [job, setJob] = createSignal<TransformJob>();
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
          const task = transform(current);
          setJob(task);
          const result = await task.result;
          if (!pending && !closed) setImage(result);
        } else {
          const lanes = await loadWaveform(current, current);
          if (!pending && !closed) setWaves(lanes);
        }
      } catch {
        if (!pending && !closed) setFailed(true);
      } finally {
        if (!closed) setJob(undefined);
      }
    }
    running = false;
  }
  let initialized = false;
  createEffect(() => {
    const delay = initialized ? 60 : 0;
    initialized = true;
    pending = request();
    setJob(undefined);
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
  const growing = () => job()?.growing?.();
  return { growing, overview: () => overview, peaks: () => info.peaks, image, waves, loadWaveform, failed };
}
