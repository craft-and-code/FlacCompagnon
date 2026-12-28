import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import type { AnalysisRequest, Options, Peaks, PlotColumns, PlotResult, Spectrum, SpectrumProgress, Summary } from "./model";
import { envelope } from "./signal";
import type { Span } from "./geometry";

/** Keep one pending FFT while dragging. Palette and axis changes reuse the linear powers. */
export function useSignal(buffer: AudioBuffer, options: () => Options, span: () => Span) {
  const [peaks, setPeaks] = createSignal<Peaks>();
  const [overview, setOverview] = createSignal<Summary>();
  const [image, setImage] = createSignal<Spectrum>();
  const [growing, setGrowing] = createSignal<SpectrumProgress>();
  const [failed, setFailed] = createSignal(false);
  const audio = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const copy = audio.map((channel) => channel.slice());
  worker.postMessage(
    { audio: copy, rate: buffer.sampleRate },
    copy.map((channel) => channel.buffer),
  );
  let id = 0,
    busy = false,
    pending: AnalysisRequest | undefined;
  function flush() {
    if (!busy && pending) {
      busy = true;
      worker.postMessage({ id, request: pending });
      pending = undefined;
    }
  }
  worker.onerror = () => setFailed(true);
  worker.onmessage = ({
    data,
  }: MessageEvent<PlotResult | PlotColumns | { peaks: Peaks } | { overview: Summary } | { error: true; id?: number }>) => {
    if ("error" in data) {
      if (data.id == null || data.id === id) {
        setGrowing(undefined);
        setFailed(true);
      }
      if (data.id != null) {
        busy = false;
        flush();
      }
      return;
    }
    if ("first" in data) {
      if (data.id !== id) return;
      const { columns, bins, first, powers } = data;
      const spectrum = growing()?.spectrum ?? {
        columns, bins, powers: new Float32Array(columns * bins), mean: new Float32Array(bins),
      };
      spectrum.powers.set(powers, first * bins);
      setGrowing({ spectrum, done: first + powers.length / bins });
      return;
    }
    if ("peaks" in data) {
      setPeaks(data.peaks);
      return;
    }
    if ("overview" in data) {
      setOverview(data.overview);
      worker.postMessage({ peaks: true });
      return;
    }
    busy = false;
    if (data.id === id) {
      setImage(data.spectrum);
      setGrowing(undefined);
    }
    flush();
  };
  const request = createMemo<AnalysisRequest | undefined>(
    () => {
      const { graph, fft, window, channel } = options();
      return graph === "spectrum" ? { ...span(), fft, window, channel } : undefined;
    },
    undefined,
    {
      equals: (a, b) =>
        a?.start === b?.start &&
        a?.end === b?.end &&
        a?.channel === b?.channel &&
        a?.fft === b?.fft &&
        a?.window === b?.window,
    },
  );
  createEffect(() => {
    const key = request();
    id++;
    setGrowing(undefined);
    setFailed(false);
    setImage(undefined);
    pending = key;
    flush();
  });
  onCleanup(() => worker.terminate());
  function loadWaveform(range: Span, { channel, split }: Pick<Options, "channel" | "split">) {
    const channels = channel === "mix" ? audio : [audio[channel === "right" ? 1 : 0] ?? audio[0]];
    const lanes = split ? channels.map((c) => [c]) : [channels];
    return lanes.map((lane) =>
      envelope(
        lane,
        Math.floor(range.start * buffer.sampleRate),
        Math.ceil(range.end * buffer.sampleRate),
        2048,
      ),
    );
  }
  const waves = createMemo(() => {
    const current = options();
    if (current.graph === "waveform") return loadWaveform(span(), current);
  });
  return { waves, overview, peaks, image, growing, loadWaveform, failed };
}
