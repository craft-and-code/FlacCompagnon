import { Channel } from "@tauri-apps/api/core";
import { batch, createSignal } from "solid-js";
import type { ExportPreviewFile } from "../types";
import type { Spectrum } from "./model";

type Start = { sampleRate: number; frames: number; width: number; height: number };
type Ready = { ready: true };

/** Where Rust's opening pass stands (see `open_inspection`). */
export type OpenStage =
  | { stage: "hashing"; done: number; total: number }
  | { stage: "counting" }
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

/** How long a stream may go quiet after the command succeeds. */
const LATE_MS = 2000;

/** Receive the preview's columns (see `open_inspection`). `complete`
 * settles after native acceptance, or rejects if the accepted preview is incomplete.
 * `stage` follows the opening pass in either mode. */
export function previewStream() {
  const [file, setFile] = createSignal<ExportPreviewFile>();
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
  const reset = () => {
    start = undefined;
    spectrum = undefined;
    done = 0;
    setGrowing(undefined);
  };
  function discard() {
    ready = true;
    clearTimeout(timer);
    reset();
    fail(Error("Preview incomplete"));
  }
  function waitForColumns() {
    clearTimeout(timer);
    timer = setTimeout(discard, LATE_MS);
  }
  type Message = Start | OpenStage | Ready | ExportPreviewFile | ArrayBuffer;
  let channel: Channel<Message> | undefined;
  function receive(message: Message) {
    if (ready) return;
    if (!(message instanceof ArrayBuffer)) {
      if ("file" in message) {
        batch(() => {
          reset();
          setFile(message);
        });
        return;
      }
      if ("stage" in message) {
        // A new fingerprint pass discards the previous opening attempt before it can draw again.
        if (message.stage === "hashing" && message.done === 0) reset();
        setStage(message);
        return;
      }
      if ("ready" in message) {
        ready = true;
        clearTimeout(timer);
        const latest = growing();
        if (!latest || latest.done !== latest.spectrum.columns) return discard();
        const { spectrum } = latest;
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
    if (!start || !spectrum || message.byteLength <= 4 || message.byteLength % 4) return;
    const first = new DataView(message).getUint32(0, true);
    const powers = new Float32Array(message, 4);
    const columns = powers.length / start.height;
    if (first !== done || !Number.isInteger(columns) || first + columns > start.width) return;
    spectrum.powers.set(powers, first * start.height);
    for (let i = 0; i < powers.length; i++) {
      spectrum.mean[i % spectrum.bins] += powers[i] / spectrum.columns;
    }
    done += columns;
    const duration = start.frames / start.sampleRate;
    setGrowing({ sampleRate: start.sampleRate, duration, spectrum, done, confirmed: false });
    if (!ready && timer != null) waitForColumns();
  }
  /** The invoke can return before the ordered channel delivers acceptance. */
  function opened() {
    if (!ready && timer == null) waitForColumns();
  }
  return {
    // Rust can release the callback only after it's received the channel. A saved PNG
    // or a selection that ends before decoding needs no callback in the webview.
    get channel() { return channel ??= new Channel<Message>(receive); },
    growing, stage, complete, opened, discard, file,
  };
}

/** A single export runs at a time. Both PNG and PDF restore the selected
 * track on success, cancellation or failure. */
export function useExportPreview() {
  const [preview, setPreview] = createSignal<ReturnType<typeof previewStream>>();
  async function run<T>(render: (channel: ReturnType<typeof previewStream>["channel"]) => Promise<T>) {
    const stream = previewStream();
    setPreview(stream);
    try {
      return await render(stream.channel);
    } finally {
      setPreview((current) => current === stream ? undefined : current);
      stream.discard();
    }
  }
  return { preview, run };
}

export type WithPreview = ReturnType<typeof useExportPreview>["run"];
