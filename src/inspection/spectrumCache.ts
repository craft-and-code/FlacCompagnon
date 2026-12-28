import type { AnalysisRequest, Spectrum } from "./model";

const MAX_BYTES = 96 * 1024 * 1024;
// Keep path hints bounded separately from the shared spectral data.
const MAX_OPENINGS = 128;
type Entry = { digest: string; spectrum: Spectrum };

const openingPath = (path: string, fast: boolean) => JSON.stringify([path, fast]);

export function spectrumKey(digest: string, request: AnalysisRequest, fast: boolean) {
  const { start, end, fft, window, channel } = request;
  return JSON.stringify([digest, start, end, fft, window, channel, fast]);
}

function byteLength({ spectrum }: Entry) {
  return spectrum.powers.byteLength + spectrum.mean.byteLength;
}

/** Keep completed transforms across track selections within one app session. */
export class SpectrumCache {
  private entries = new Map<string, Entry>();
  private openings = new Map<string, string>();
  private bytes = 0;

  constructor(private readonly limit = MAX_BYTES) {}

  /** Suggest a cached opening by path. The caller still verifies the digest. */
  getOpening(path: string, fast: boolean) {
    const alias = openingPath(path, fast);
    const key = this.openings.get(alias);
    if (key == null) return;
    this.openings.delete(alias);
    const entry = this.get(key);
    if (entry) this.openings.set(alias, key);
    return entry;
  }

  /** Multiple paths may point to the same verified transform without copying its powers. */
  rememberOpening(path: string, fast: boolean, key: string) {
    if (!this.entries.has(key)) return;
    const alias = openingPath(path, fast);
    this.openings.delete(alias);
    this.openings.set(alias, key);
    if (this.openings.size > MAX_OPENINGS) {
      const oldest = this.openings.keys().next().value;
      if (oldest !== undefined) this.openings.delete(oldest);
    }
  }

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
