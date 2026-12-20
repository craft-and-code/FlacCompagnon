import type { Spectrum } from "./model";

const MAX_BYTES = 96 * 1024 * 1024;
type Entry = { digest: string; spectrum: Spectrum };

function byteLength({ spectrum }: Entry) {
  return spectrum.powers.byteLength + spectrum.mean.byteLength;
}

/** Keep completed transforms across track selections within one app session. */
export class SpectrumCache {
  private entries = new Map<string, Entry>();
  private bytes = 0;

  constructor(private readonly limit = MAX_BYTES) {}

  get(key: string) {
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.entries.set(key, entry);
    }
    return entry;
  }

  set(key: string, entry: Entry) {
    const size = byteLength(entry);
    if (size > this.limit) return;
    const previous = this.entries.get(key);
    if (previous) {
      this.bytes -= byteLength(previous);
      this.entries.delete(key);
    }
    this.entries.set(key, entry);
    this.bytes += size;
    for (const [oldKey, old] of this.entries) {
      if (this.bytes <= this.limit) break;
      this.entries.delete(oldKey);
      this.bytes -= byteLength(old);
    }
  }
}
