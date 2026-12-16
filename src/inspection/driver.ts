import type { Options, Peaks, Summary, Spectrum, Channel } from "./model";
import type { Span } from "./geometry";

export type Driver = {
  signal(
    options: () => Options,
    span: () => Span,
  ): {
    overview: () => Summary | undefined;
    peaks: () => Peaks | undefined;
    image: () => Spectrum | undefined;
    waves: () => Summary[] | undefined;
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
    play: (range: Span) => void;
    stop: () => void;
    loop: () => boolean;
    toggleLoop: () => void;
    mono?: () => boolean;
    toggleMono?: () => void;
  };
};
