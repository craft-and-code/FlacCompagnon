import {
  channels,
  fftSizes,
  inks,
  palettes,
  windows,
  type AudioSource,
  type Snapshot,
} from "./model";
import { crc32 } from "./crc";

export type Version = { name: string; image: Blob; view?: Snapshot };
const signature = "FlacCompagnonView" + String.fromCharCode(0);
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const slug = (s: string) =>
  s
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const base = (name: string) => name.replace(/\.[^.]+$/, "");
export const prefix = (name: string) => slug(base(name)).slice(0, 44) || "audio";

export function versionName(name: string, { options: o, notes, span }: Snapshot, finding?: string) {
  const settings =
    o.graph === "spectrum"
      ? [
          "fft" + o.fft,
          slug(o.window),
          o.palette,
          o.log ? "log" : "linear",
          o.floor + "to" + o.ceiling + "db",
        ]
      : [o.split ? "split" : "combined", o.rms ? "rms" : "wave", "x" + o.gain];
  return [
    prefix(name),
    o.graph,
    ...settings,
    o.channel,
    finding && slug(finding).slice(0, 24),
    Math.round(span.start * 1000) + "-" + Math.round(span.end * 1000) + "ms",
    notes.length ? slug(notes[0].text).slice(0, 22) : "",
  ]
    .filter(Boolean)
    .join("_");
}

/** A local image can be replaced independently. Validate every editable field before restoring it. */
export function validView(view: Snapshot, audio: AudioSource) {
  const { options: o, span, band, notes } = view;
  const { duration, sampleRate } = audio.buffer;
  const range = (a: number, b: number, max: number) =>
    Number.isFinite(a) && Number.isFinite(b) && a >= 0 && a <= b && b <= max;
  return (
    o &&
    ["waveform", "spectrum"].includes(o.graph) &&
    channels.includes(o.channel) &&
    (audio.buffer.numberOfChannels >= 2 || o.channel !== "right") &&
    windows.includes(o.window) &&
    fftSizes.includes(o.fft) &&
    palettes.includes(o.palette) &&
    [1, 2, 4, 8].includes(o.gain) &&
    [o.log, o.split, o.rms, o.peaks].every((v) => typeof v === "boolean") &&
    Number.isFinite(o.floor) &&
    Number.isFinite(o.ceiling) &&
    o.floor >= -150 &&
    o.floor <= -30 &&
    o.ceiling <= 0 &&
    o.ceiling >= -60 &&
    o.ceiling - o.floor >= 10 &&
    span &&
    range(span.start, span.end, duration) &&
    span.end > span.start &&
    band &&
    range(band.low, band.high, sampleRate / 2) &&
    band.high > band.low &&
    Array.isArray(notes) &&
    notes.every(
      (n) =>
        n &&
        (n.waveY == null || range(n.waveY, n.waveY, 1)) &&
        typeof n.text === "string" &&
        n.text.length <= 100 &&
        inks.includes(n.ink) &&
        range(n.start, n.end, duration) &&
        ((n.low == null && n.high == null) ||
          (n.low != null && n.high != null && range(n.low, n.high, sampleRate / 2))),
    )
  );
}

export async function embed(png: Blob, digest: string, view: Snapshot) {
  const json = encoder.encode(JSON.stringify({ version: 2, digest, view }));
  if (json.length > 48000) throw new RangeError();
  const data = encoder.encode(signature + btoa(String.fromCharCode(...json)));
  const chunk = new Uint8Array(data.length + 12),
    dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length);
  chunk.set(encoder.encode("tEXt"), 4);
  chunk.set(data, 8);
  dv.setUint32(8 + data.length, crc32(chunk.subarray(4, -4)));
  return new Blob([png.slice(0, 33), chunk, png.slice(33)], { type: "image/png" });
}
type SavedPng = {
  image: Blob;
  entry?: { digest: string; view: Snapshot };
};

async function readPng(file: File): Promise<SavedPng | undefined> {
  const bytes = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  if (
    bytes.length < 45 ||
    decoder.decode(bytes.slice(1, 4)) !== "PNG" ||
    file.size > 64 * 1024 * 1024
  )
    return;
  const image = file.slice(0, file.size, "image/png");
  const dv = new DataView(bytes.buffer);
  const size = dv.getUint32(33);
  if (decoder.decode(bytes.slice(37, 41)) === "tEXt" && size <= bytes.length - 45) {
    const text = decoder.decode(bytes.slice(41, 41 + size));
    if (text.startsWith(signature)) {
      if (dv.getUint32(41 + size) !== crc32(bytes.subarray(37, 41 + size))) return;
      try {
        const entry = JSON.parse(
          decoder.decode(
            Uint8Array.from(atob(text.slice(signature.length)), (c) => c.charCodeAt(0)),
          ),
        );
        if (
          typeof entry.digest !== "string" ||
          entry.version !== 2 ||
          !entry.view
        )
          return;
        return { image, entry };
      } catch {
        return;
      }
    }
  }
  return { image };
}

function isBatchPng(file: File, audioName: string) {
  return file.name.toLowerCase() === (base(audioName) + ".png").toLowerCase();
}

export async function readVersion(file: File, audio: AudioSource): Promise<Version | undefined> {
  const png = await readPng(file);
  if (!png) return;
  const { entry, image } = png;
  if (entry) {
    if (entry.digest === audio.digest && validView(entry.view, audio))
      return { name: file.name, image, view: entry.view };
  } else if (isBatchPng(file, audio.name)) {
    return { name: file.name, image };
  }
}

/** Browsing a PNG needs its file identity, without restoring any editable state. */
export async function readAssociatedImage(file: File, batchName: string, digest: string | null) {
  const png = await readPng(file);
  if (!png) return;
  const portableName = (name: string) => name.toLowerCase().normalize("NFC");
  if (png.entry ? png.entry.digest !== digest : portableName(file.name) !== portableName(batchName)) return;
  return { name: file.name, image: png.image };
}
