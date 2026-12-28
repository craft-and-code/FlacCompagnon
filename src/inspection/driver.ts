import type { Options, Peaks, Summary, Spectrum, Channel } from "./model";
import type { Span } from "./geometry";
import type { InspectionLoudnessPoint } from "../types";

export type Driver = {
  loudness?: () => Promise<InspectionLoudnessPoint[]>;
  signal(
    options: () => Options,
    span: () => Span,
  ): {
    overview: () => Summary | undefined;
    peaks: () => Peaks | undefined;
    image: () => Spectrum | undefined;
    growing?: () => import("./model").SpectrumProgress | undefined;
    waves: () => Summary[] | undefined;
    loadWaveform: (range: Span, options: Pick<Options, "channel" | "split">) => Summary[] | Promise<Summary[]>;
    failed: () => boolean;
  };
  listen(
    channel: () => Channel,
    error: () => void,
    initial: number,
  ): {
    playing: () => boolean;
    cursor: () => number;
    seek: (time: number, span?: Span) => void;
    play: (range: Span, from?: number) => void;
    stop: () => void;
    loop: () => boolean;
    toggleLoop: () => void;
    mono?: () => boolean;
    toggleMono?: () => void;
  };
};
