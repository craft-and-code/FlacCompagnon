import { Channel } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import type { Spectrum } from "./model";

type Start = { sampleRate: number; frames: number; width: number; height: number };
type Ready = { ready: true };

/** Where Rust's opening pass stands (see `open_inspection`). */
export type OpenStage =
  | { stage: "hashing"; done: number; total: number }
  | { stage: "decoding"; done: number; total: number }
  | { stage: "measuring" };

/** A whole-track spectrogram filling in from left to right while Rust decodes. */
export type GrowingPreview = {
  sampleRate: number;
  duration: number;
  spectrum: Spectrum;
  /** Finished columns; the rest are still silent. */
  done: number;
  /** The native inspector accepted this opening attempt. */
  confirmed: boolean;
};

/** How long to wait, after the track is open, for columns still in transit. */
const LATE_MS = 2000;

/** Receive the Fast preview's columns (see `open_inspection`). `complete`
 * settles after native acceptance, or rejects if the accepted preview is incomplete.
 * `stage` follows the opening pass in either mode. */
export function previewStream() {
  const [growing, setGrowing] = createSignal<GrowingPreview>();
  const [stage, setStage] = createSignal<OpenStage>();
  let finish!: (spectrum: Spectrum) => void;
  let fail!: (error: Error) => void;
  const complete = new Promise<Spectrum>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  void complete.catch(() => {});
  let start: Start | undefined;
  let spectrum: Spectrum | undefined;
  let done = 0;
  let ready = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const incomplete = () => fail(Error("Preview incomplete"));
  const channel = new Channel<Start | OpenStage | Ready | ArrayBuffer>((message) => {
    if (!(message instanceof ArrayBuffer)) {
      if ("stage" in message) {
        setStage(message);
        return;
      }
      if ("ready" in message) {
        if (ready) return;
        ready = true;
        clearTimeout(timer);
        const latest = growing();
        if (!latest || latest.done !== latest.spectrum.columns) return incomplete();
        const { spectrum } = latest;
        for (let i = 0; i < spectrum.powers.length; i++) {
          spectrum.mean[i % spectrum.bins] += spectrum.powers[i] / spectrum.columns;
        }
        setGrowing({ ...latest, confirmed: true });
        finish(spectrum);
        return;
      }
      start = message;
      done = 0;
      setGrowing(undefined);
      spectrum = {
        powers: new Float32Array(start.width * start.height),
        mean: new Float32Array(start.height),
        columns: start.width,
        bins: start.height,
      };
      return;
    }
    if (!start || !spectrum || message.byteLength < 4) return;
    const first = new DataView(message).getUint32(0, true);
    const powers = new Float32Array(message.slice(4));
    const columns = powers.length / start.height;
    if (first !== done || !Number.isInteger(columns) || first + columns > start.width) return;
    spectrum.powers.set(powers, first * start.height);
    done += columns;
    const duration = start.frames / start.sampleRate;
    setGrowing({ sampleRate: start.sampleRate, duration, spectrum, done, confirmed: false });
  });
  /** The invoke can return before the ordered channel delivers acceptance. */
  function opened() {
    if (!ready) timer = setTimeout(incomplete, LATE_MS);
  }
  return { channel, growing, stage, complete, opened };
}
