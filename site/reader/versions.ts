import { base, prefix, readVersion, type Version } from "../../src/inspection/versions";
import type { AudioSource, Snapshot } from "../../src/inspection/model";
import type { Directory } from "./files";
export * from "../../src/inspection/versions";

function missing(error: unknown) {
  return error instanceof DOMException && error.name === "NotFoundError";
}
export async function existing(dir: Directory, audio: AudioSource) {
  const records: { modified: number; record: Version }[] = [];
  let folder: Directory;
  try {
    folder = (await dir.getDirectoryHandle("spectrograms")) as Directory;
  } catch (e) {
    if (missing(e)) return [];
    throw e;
  }
  for await (const entry of folder.values()) {
    const name = entry.name;
    if (entry.kind !== "file" || !name.toLowerCase().endsWith(".png")) continue;
    if (
      !name.startsWith(prefix(audio.name) + "_") &&
      name.toLowerCase() !== (base(audio.name) + ".png").toLowerCase()
    )
      continue;
    const file = await (entry as FileSystemFileHandle).getFile();
    const record = await readVersion(file, audio);
    if (record) records.push({ modified: file.lastModified, record });
  }
  return records.sort((a, b) => b.modified - a.modified).map((r) => r.record);
}

/** Only explicit saves create a directory. Reserve each name inside the origin lock. */
export async function storeVersion(
  dir: Directory | undefined,
  versions: Version[],
  stem: string,
  image: Blob,
  view: Snapshot,
) {
  async function write() {
    const folder = await dir?.getDirectoryHandle("spectrograms", { create: true });
    for (let n = 1; ; n++) {
      const name = stem + "_v" + String(n).padStart(2, "0") + ".png";
      if (versions.some((v) => v.name === name)) continue;
      if (folder) {
        try {
          await folder.getFileHandle(name);
          continue;
        } catch (e) {
          if (!missing(e)) throw e;
        }
        const handle = await folder.getFileHandle(name, { create: true });
        const writer = await handle.createWritable({
          mode: "exclusive",
        } as FileSystemCreateWritableOptions);
        try {
          if ((await handle.getFile()).size !== 0) {
            await writer.abort();
            continue;
          }
          await writer.write(image);
          await writer.close();
        } catch (e) {
          await writer.abort().catch(() => {});
          throw e;
        }
      }
      return { image, view, name };
    }
  }
  return dir && navigator.locks ? navigator.locks.request("fc-save-views", write) : write();
}
