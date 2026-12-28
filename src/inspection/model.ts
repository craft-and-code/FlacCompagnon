import type { Band, Span } from "./geometry";
import { DEFAULT_SPECTROGRAM_COLOR, SPECTROGRAM_COLORS } from "../spectrogramColors";

export const palettes = [...SPECTROGRAM_COLORS, "mono"] as const;
export const inks = ["mint", "gold", "pink", "blue"] as const;
export const windows = ["Hann", "Hamming", "Blackman-Harris"] as const;
export const fftSizes = [256, 512, 1024, 2048, 4096, 8192, 16384] as const;
export const channels = ["mix", "left", "right"] as const;
export type Channel = (typeof channels)[number];
export type Options = {
  graph: "spectrum" | "waveform";
  channel: Channel;
  fft: (typeof fftSizes)[number];
  window: (typeof windows)[number];
  palette: (typeof palettes)[number];
  log: boolean;
  floor: number;
  ceiling: number;
  split: boolean;
  rms: boolean;
  peaks: boolean;
  gain: number;
};
export const defaults: Options = {
  graph: "spectrum",
  channel: "mix",
  fft: 4096,
  window: "Hann",
  palette: DEFAULT_SPECTROGRAM_COLOR,
  log: false,
  floor: -115,
  ceiling: 0,
  split: true,
  rms: true,
  peaks: true,
  gain: 1,
};

export type Note = Span & {
  low?: number;
  high?: number;
  waveY?: number;
  text: string;
  ink: (typeof inks)[number];
};
export type Snapshot = { options: Options; span: Span; band: Band; notes: Note[] };
/** Keep explicit style and FFT choices apart from settings inherited by the view. */
export type ViewDraft = { view: Snapshot; palettePinned: boolean; fftPinned: boolean };
export type Tool = "zoom" | "marker" | "area";
export type Peaks = import("../types").InspectionPeaks;
export type AudioSource = {
  name: string;
  buffer: Pick<AudioBuffer, "duration" | "numberOfChannels" | "sampleRate">;
  crc: string;
  digest: string;
  bits: number | null;
};
export type Summary = { min: Float32Array; max: Float32Array; rms: Float32Array; meanSquare: number };
export type AnalysisRequest = Span & Pick<Options, "fft" | "window" | "channel">;
export type Spectrum = { powers: Float32Array; mean: Float32Array; columns: number; bins: number };
export type SpectrumProgress = { spectrum: Spectrum; done: number };
export const spectrumPercent = (done: number, columns: number) => Math.floor(100 * done / columns) + "%";
export type PlotColumns = { id: number; columns: number; bins: number; first: number; powers: Float32Array };
export type PlotResult = { id: number; spectrum: Spectrum };
export type Translator = (english: string, french: string) => string;

/** The first view of a track: all of it, at the Fast preview's FFT in Fast mode. */
export function initialView(
  buffer: Pick<AudioSource["buffer"], "duration" | "sampleRate">,
  fft: Options["fft"] = defaults.fft,
): Snapshot {
  return {
    options: { ...defaults, fft },
    span: { start: 0, end: buffer.duration },
    band: { low: 0, high: buffer.sampleRate / 2 },
    notes: [],
  };
}
