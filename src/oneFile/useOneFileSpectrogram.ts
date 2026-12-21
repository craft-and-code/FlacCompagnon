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
  let id: number | undefined;
  // A newer file, or closing the window, makes every older await a no-op.
  let generation = 0;
  const spectra = new Map<Channel, Spectrum>();
  const patch = (mine: number, change: Partial<OneFileView>) => {
    if (mine === generation) setView((v) => v && { ...v, ...change });
  };

  function close() {
    generation++;
    if (id != null) void api.closeInspection(id).catch(() => {});
    id = undefined;
    spectra.clear();
    setView(undefined);
    setStream(undefined);
  }
  onCleanup(close);

  async function transform(session: number, duration: number, channel: Channel) {
    const cached = spectra.get(channel);
    if (cached) return cached;
    const request = { start: 0, end: duration, fft: FAST_FFT, window: "Hann", channel } as const;
    const spectrum = unpack(await api.inspectionSpectrum(session, request), FAST_FFT);
    spectra.set(channel, spectrum);
    return spectrum;
  }

  async function show(path: string) {
    const session = crypto.getRandomValues(new Uint32Array(1))[0];
    const name = fileName(path);
    const stream = previewStream();
    const mine = batch(() => {
      close();
      id = session;
      setStream(stream);
      setView({ path, name, channel: "mix" });
      return generation;
    });
    try {
      // Fast is forced here whatever the inspector's quality setting says.
      const info = await api.openInspection(session, path, prefix(name), true, stream.channel);
      if (mine !== generation) return;
      const { sampleRate, numberOfChannels: channels, duration } = info;
      patch(mine, { sampleRate, channels, duration });
      let spectrum: Spectrum;
      if (info.fastPreview) {
        stream.opened();
        // A preview that stopped short is computed again in one piece.
        spectrum = await stream.complete.catch(() => transform(session, duration, "mix"));
      } else {
        // Saved views beside the file stop Rust from streaming; draw the same view.
        spectrum = await transform(session, duration, "mix");
      }
      spectra.set("mix", spectrum);
      patch(mine, { spectrum });
    } catch (e) {
      patch(mine, { error: String(e) });
    }
  }

  async function chooseChannel(channel: Channel) {
    const current = view();
    if (!current || current.duration == null || id == null || channel === current.channel) return;
    const mine = generation;
    patch(mine, { channel, spectrum: spectra.get(channel), error: undefined });
    try {
      const spectrum = await transform(id, current.duration, channel);
      if (view()?.channel === channel) patch(mine, { spectrum });
    } catch (e) {
      patch(mine, { error: String(e) });
    }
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
