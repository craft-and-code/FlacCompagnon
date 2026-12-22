import { open } from "@tauri-apps/plugin-dialog";
import { batch, createSignal, onCleanup } from "solid-js";
import * as api from "../api";
import { AUDIO_EXTS } from "../format";
import type { Channel, Spectrum } from "../inspection/model";
import { previewStream, type GrowingPreview, type OpenStage } from "../inspection/previewStream";
import { FAST_FFT } from "../inspection/spectrogramPrefs";
import { unpack } from "../inspection/useNativeSignal";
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
  type Session = { id: number; spectra: Map<Channel, Promise<Spectrum>> };
  let active: Session | undefined;

  const patch = (session: Session, change: Partial<OneFileView>, channel?: Channel) => {
    if (session !== active) return;
    setView((v) => (v && (channel == null || v.channel === channel) ? { ...v, ...change } : v));
  };

  function close() {
    const session = active;
    active = undefined;
    if (session) void api.closeInspection(session.id).catch(() => {});
    setView(undefined);
    setStream(undefined);
  }
  onCleanup(close);

  async function transform(session: Session, duration: number, channel: Channel) {
    const request = { start: 0, end: duration, fft: FAST_FFT, window: "Hann", channel } as const;
    return unpack(await api.inspectionSpectrum(session.id, request), FAST_FFT);
  }

  async function display(session: Session, channel: Channel, load: () => Promise<Spectrum>) {
    // Switching channels can reuse a transform that's still in flight.
    let pending = session.spectra.get(channel);
    if (!pending) {
      pending = load();
      session.spectra.set(channel, pending);
    }
    try {
      patch(session, { spectrum: await pending, error: undefined }, channel);
    } catch (e) {
      if (session.spectra.get(channel) === pending) session.spectra.delete(channel);
      patch(session, { error: String(e) }, channel);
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
      const info = await api.openInspection(session.id, path, prefix(name), true, stream.channel);
      if (session !== active) return;
      const { sampleRate, numberOfChannels: channels, duration } = info;
      const mix = () => transform(session, duration, "mix");
      // A stopped stream falls back to one complete transform. Saved views
      // beside the file prevent streaming and use the same transform directly.
      if (info.fastPreview) stream.opened();
      const drawing = display(session, "mix", () =>
        info.fastPreview
          ? stream.complete.catch((error) => {
              if (session !== active) throw error;
              return mix();
            })
          : mix(),
      );
      patch(session, { sampleRate, channels, duration });
      await drawing;
    } catch (e) {
      patch(session, { error: String(e) });
    }
  }

  async function chooseChannel(channel: Channel) {
    const current = view();
    const session = active;
    if (!current || current.duration == null || !session || channel === current.channel) return;
    const duration = current.duration;
    patch(session, { channel, spectrum: undefined, error: undefined });
    await display(session, channel, () => transform(session, duration, channel));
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
    growing: (): GrowingPreview | undefined => stream()?.growing(),
    stage: (): OpenStage | undefined => stream()?.stage(),
    pick,
    show,
    close,
    chooseChannel,
  };
}
