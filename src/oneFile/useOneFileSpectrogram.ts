import { open } from "@tauri-apps/plugin-dialog";
import { batch, createSignal, onCleanup, untrack } from "solid-js";
import * as api from "../api";
import { AUDIO_EXTS } from "../format";
import type { Channel, Spectrum } from "../inspection/model";
import { previewStream, type GrowingPreview, type OpenStage } from "../inspection/previewStream";
import { openingSpectrumRequest } from "../inspection/spectrogramPrefs";
import { reuseSpectrum, transformSpectrum, type TransformJob } from "../inspection/transformSpectrum";
import { prefix } from "../inspection/versions";

// The Spectrograms menu's one-file viewer shows a whole-track Fast
// spectrogram and nothing else, like a standalone spectrum viewer. It opens
// the same native inspection session as the inspector, but runs none of the
// analysis checks and never adds the file to the list.

export type OneFileView = {
  path: string;
  name: string;
  channel: Channel;
  /** From the opened session; absent while Rust is still opening the file. */
  sampleRate?: number;
  channels?: number;
  duration?: number;
  /** The finished spectrogram of `channel`. */
  spectrum?: Spectrum;
  error?: string;
};

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

export function useOneFileSpectrogram() {
  const [view, setView] = createSignal<OneFileView>();
  const [stream, setStream] = createSignal<ReturnType<typeof previewStream>>();
  type Session = { id: number; spectra: Map<Channel, Spectrum | TransformJob> };
  const [drawing, setDrawing] = createSignal<{ job: TransformJob }>();
  let active: Session | undefined;

  const patch = (session: Session, change: Partial<OneFileView>, channel?: Channel) => {
    if (session !== active) return;
    setView((v) => (v && (channel == null || v.channel === channel) ? { ...v, ...change } : v));
  };

  function close() {
    const session = active;
    active = undefined;
    if (session) void api.closeInspection(session.id).catch(() => {});
    untrack(stream)?.discard();
    setView(undefined);
    setStream(undefined);
    setDrawing(undefined);
  }
  onCleanup(close);

  function transform(session: Session, duration: number, channel: Channel) {
    const request = { ...openingSpectrumRequest(duration, true), channel };
    return transformSpectrum(session.id, request, true);
  }

  function channelJob(session: Session, channel: Channel, load: () => TransformJob) {
    const cached = session.spectra.get(channel);
    // Follow the same stream until the native result arrives. Afterward, use the cache only after verification.
    if (cached) return "result" in cached ? cached : reuseSpectrum(session.id, cached);
    const task = load();
    session.spectra.set(channel, task);
    void task.result.then(
      (spectrum) => session.spectra.set(channel, spectrum),
      () => session.spectra.delete(channel),
    );
    return task;
  }

  async function display(session: Session, channel: Channel, load: () => TransformJob) {
    // The same transform can outlive several successive selections of its channel.
    const selection = { job: channelJob(session, channel, load) };
    setDrawing(selection);
    try {
      const spectrum = await selection.job.result;
      if (drawing() === selection) patch(session, { spectrum, error: undefined }, channel);
    } catch (e) {
      if (drawing() === selection) patch(session, { error: String(e) }, channel);
    }
  }

  async function show(path: string) {
    const session: Session = {
      id: crypto.getRandomValues(new Uint32Array(1))[0],
      spectra: new Map(),
    };
    const name = fileName(path);
    const stream = previewStream();
    batch(() => {
      close();
      active = session;
      setStream(stream);
      setView({ path, name, channel: "mix" });
    });
    try {
      // Fast is forced here whatever the inspector's quality setting says.
      const info = await api.openInspection(
        session.id, path, prefix(name), { fast: true, policy: "live" }, stream.channel,
      );
      if (session !== active) return;
      const { sampleRate, numberOfChannels: channels, duration } = info;
      const mix = () => transform(session, duration, "mix");
      if (info.streamed) stream.opened();
      else stream.discard();
      const drawing = display(session, "mix", () => {
        if (!info.streamed) return mix();
        const [retry, setRetry] = createSignal<TransformJob>();
        return {
          growing: () => {
            const replacement = retry();
            return replacement ? replacement.growing?.() : stream.growing();
          },
          result: stream.complete.catch((error) => {
            if (session !== active) throw error;
            const job = mix();
            setRetry(job);
            return job.result;
          }),
        };
      });
      patch(session, { sampleRate, channels, duration });
      await drawing;
    } catch (e) {
      patch(session, { error: String(e) });
      stream.discard();
    }
  }

  async function chooseChannel(channel: Channel) {
    const current = view();
    const session = active;
    if (!current || current.duration == null || !session || (channel === current.channel && !current.error)) return;
    const duration = current.duration;
    await batch(() => {
      patch(session, { channel, spectrum: undefined, error: undefined });
      return display(session, channel, () => transform(session, duration, channel));
    });
  }

  async function pick() {
    const chosen = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "Audio files", extensions: AUDIO_EXTS }],
    }).catch(() => null);
    if (typeof chosen === "string") await show(chosen);
  }

  return {
    view,
    /** The Fast preview filling in while Rust decodes. */
    growing: (): GrowingPreview | undefined => {
      if (view()?.error) return;
      const selection = drawing();
      return selection ? selection.job.growing?.() : stream()?.growing();
    },
    stage: (): OpenStage | undefined => stream()?.stage(),
    pick,
    show,
    close,
    chooseChannel,
  };
}
