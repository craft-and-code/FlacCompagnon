import type { AudioSource, Translator } from "../../src/inspection/model";
import type { Track } from "../../src/inspection/evidence";

import { crc32 } from "../../src/inspection/crc";
export { crc32 };

export type LocalAudio = AudioSource & { size: number; buffer: AudioBuffer };
export function matches(track: Track, source: Pick<LocalAudio, "name" | "size" | "crc">) {
  return (
    track.file_name === source.name &&
    track.size_bytes === source.size &&
    typeof track.file_crc32 === "string" &&
    track.file_crc32.toLowerCase() === source.crc
  );
}

// Preserve the source rate. Decoding at the sound card's rate would move spectral limits.
export function describe(bytes: Uint8Array) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));
  if (bytes.length >= 42 && ascii(0) === "fLaC" && (bytes[4] & 127) === 0) {
    const word = dv.getUint32(18);
    return {
      rate: word >>> 12,
      channels: ((word >>> 9) & 7) + 1,
      bits: ((word >>> 4) & 31) + 1,
      frames: (word & 15) * 4294967296 + dv.getUint32(22),
    };
  }
  if (bytes.length >= 44 && ascii(0) === "RIFF" && ascii(8) === "WAVE") {
    let header,
      block = 0,
      data = 0;
    for (let i = 12; i + 8 <= bytes.length;) {
      const size = dv.getUint32(i + 4, true);
      if (size > bytes.length - i - 8) return;
      if (ascii(i) === "fmt " && size >= 16 && [1, 3, 65534].includes(dv.getUint16(i + 8, true))) {
        header = {
          channels: dv.getUint16(i + 10, true),
          rate: dv.getUint32(i + 12, true),
          bits: dv.getUint16(i + 22, true),
        };
        block = dv.getUint16(i + 20, true);
      }
      if (ascii(i) === "data") data = size;
      i += 8 + size + (size & 1);
    }
    if (header && data && block) return { ...header, frames: data / block };
  }
}
export async function decode(file: File, t: Translator): Promise<LocalAudio> {
  if (file.size > 384 * 1024 * 1024)
    throw Error(t("Audio exceeds 384 MiB.", "Le fichier audio dépasse 384 Mio."));
  const raw = await file.arrayBuffer(),
    bytes = new Uint8Array(raw);
  const info = describe(bytes);
  if (
    !info ||
    ![1, 2].includes(info.channels) ||
    !info.frames ||
    info.frames * info.channels > 90000000 ||
    info.rate < 8000 ||
    info.rate > 192000
  )
    throw Error(
      t(
        "Choose a mono or stereo FLAC or PCM WAV, 8–192 kHz, up to 90 million samples.",
        "Choisissez un FLAC ou WAV PCM mono ou stéréo, 8 à 192 kHz, jusqu’à 90 millions d’échantillons.",
      ),
    );
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
  const digest = Array.from(hash, (v) => v.toString(16).padStart(2, "0")).join("");
  const crc = crc32(bytes).toString(16).padStart(8, "0");
  const ctx = new OfflineAudioContext(info.channels, 1, info.rate);
  const buffer = await ctx.decodeAudioData(raw);
  if (
    buffer.numberOfChannels !== info.channels ||
    buffer.sampleRate !== info.rate ||
    buffer.length !== info.frames
  )
    throw Error(
      t(
        "The decoded signal differs from the audio header.",
        "Le signal décodé diffère de l’en-tête audio.",
      ),
    );
  return { buffer, digest, crc, bits: info.bits, size: file.size, name: file.name };
}

export type Directory = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
export const pickDirectory = (
  globalThis as typeof globalThis & {
    showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<Directory>;
  }
).showDirectoryPicker?.bind(globalThis);

export async function audioFiles(dir: Directory) {
  const names: string[] = [];
  for await (const entry of dir.values())
    if (entry.kind === "file" && /\.(flac|wav)$/i.test(entry.name)) names.push(entry.name);
  return names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}
