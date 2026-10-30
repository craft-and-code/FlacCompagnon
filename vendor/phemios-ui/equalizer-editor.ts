/** Renderer state only. Aède owns defaults, validation, modes, coefficients and curves. */
export interface EqBand {
  enabled: boolean;
  kind: string;
  frequency_hz: number;
  gain_db: number;
  q: number;
}
export interface EqControls {
  enabled: boolean;
  band_count: number;
  bands: EqBand[];
  mode: string;
  graphic: Record<string, number[]>;
  channels_linked: boolean;
  right: EqControls | null;
}
export interface EqView {
  version: number;
  equalizer: EqControls;
  modes: string[];
  kinds: string[];
  gain_kinds: string[];
  default_band: EqBand;
  limits: Record<"frequency_hz" | "gain_db" | "q" | "band_count", [number, number]>;
  response: {
    sample_rate: number;
    frequencies_hz: number[];
    channels: {
      graphic_key: string | null;
      bands: EqBand[];
      sum_db: number[];
      bands_db: number[][];
    }[];
  };
}
export interface EqEditorState {
  document: string | null;
  view: EqView | null;
  busy: boolean;
  inspecting: boolean;
  dirty: boolean;
  error: string;
  rate: number;
}
interface Host {
  scope: () => unknown;
  disabled: () => boolean;
  read: () => Promise<string>;
  inspect: (text: string, rate: number) => Promise<string>;
  commit: (text: string) => void | Promise<void>;
}
const initial = (rate = 48000): EqEditorState => ({
  document: null,
  view: null,
  busy: false,
  inspecting: false,
  dirty: false,
  error: "",
  rate,
});
function parseView(text: string): EqView {
  if (text.length > 4 * 1024 * 1024) throw Error("Equalizer response exceeds 4 MiB.");
  const value = JSON.parse(text) as EqView;
  const grid = value?.response?.frequencies_hz;
  const finite = (values: unknown, count: number): values is number[] =>
    Array.isArray(values) &&
    values.length === count &&
    values.every((v) => typeof v === "number" && Number.isFinite(v));
  if (
    value?.version !== 1 ||
    !value.equalizer ||
    !Array.isArray(value.modes) ||
    !Array.isArray(value.kinds) ||
    !Array.isArray(value.gain_kinds) ||
    !value.default_band ||
    !value.limits ||
    !Array.isArray(grid) ||
    grid.length < 16 ||
    grid.length > 1024 ||
    !grid.every((f) => Number.isFinite(f) && f > 0) ||
    value.response.channels?.length !== 2 ||
    !value.response.channels.every(
      (c) =>
        Array.isArray(c.bands) &&
        c.bands.length <= 32 &&
        finite(c.sum_db, grid.length) &&
        Array.isArray(c.bands_db) &&
        c.bands_db.length === c.bands.length &&
        c.bands_db.every((b) => finite(b, grid.length)),
    )
  )
    throw Error("Equalizer inspection requires the current Aède core.");
  return value;
}
/** Last owner wins, including across every native await. No optimistic playback mutation. */
export class EqualizerController {
  private epoch = 0;
  private queued: { change: (eq: EqControls, view: EqView) => void; dirty: boolean }[] = [];
  private current = initial();
  constructor(
    private host: Host,
    private publish: (state: EqEditorState) => void,
  ) {}
  get state() {
    return this.current;
  }
  private set(patch: Partial<EqEditorState>) {
    this.current = { ...this.current, ...patch };
    this.publish(this.current);
  }
  retire() {
    this.epoch++;
    this.queued = [];
    this.current = initial(this.current.rate);
    this.publish(this.current);
  }
  private ticket() {
    const epoch = ++this.epoch,
      scope = this.host.scope();
    return () => epoch === this.epoch && scope === this.host.scope() && !this.host.disabled();
  }
  async load() {
    if (this.host.disabled()) return;
    this.queued = [];
    const fresh = this.ticket();
    this.set({ busy: true, inspecting: false, error: "" });
    try {
      const document = await this.host.read();
      if (!fresh()) return;
      const view = parseView(await this.host.inspect(document, this.current.rate));
      if (!fresh()) return;
      this.set({ document, view, dirty: false });
    } catch (error) {
      if (fresh()) this.set({ error: String(error) });
    } finally {
      if (fresh()) this.set({ busy: false });
    }
  }
  async edit(change: (equalizer: EqControls, view: EqView) => void, dirty = true) {
    if (
      this.host.disabled() ||
      !this.current.view ||
      !this.current.document ||
      (this.current.busy && !this.current.inspecting)
    )
      return;
    this.queued.push({ change, dirty });
    if (this.current.busy) return;
    while (this.queued.length) {
      const changes = this.queued.splice(0),
        fresh = this.ticket(),
        base = this.current;
      this.set({ busy: true, inspecting: true, error: "" });
      try {
        const equalizer = structuredClone(base.view!.equalizer);
        for (const pending of changes) pending.change(equalizer, base.view!);
        const profile = JSON.parse(base.document!);
        profile.equalizer = equalizer;
        const document = JSON.stringify(profile);
        const view = parseView(await this.host.inspect(document, base.rate));
        if (!fresh()) return;
        this.set({ document, view, dirty: base.dirty || changes.some((c) => c.dirty) });
      } catch (error) {
        if (fresh()) this.set({ error: String(error) });
      } finally {
        if (fresh()) this.set({ busy: false, inspecting: false });
      }
      if (!fresh()) return;
    }
  }
  async rate(rate: number) {
    if (this.current.busy || this.host.disabled()) return;
    this.set({ rate });
    await this.edit(() => {}, false);
  }
  async apply() {
    if (
      this.current.busy ||
      !this.current.dirty ||
      !this.current.document ||
      this.host.disabled() ||
      this.current.error
    )
      return;
    const fresh = this.ticket(),
      document = this.current.document;
    this.set({ busy: true, error: "" });
    try {
      await this.host.commit(document);
      if (fresh()) this.set({ dirty: false });
    } catch (error) {
      if (fresh()) this.set({ error: String(error) });
    } finally {
      if (fresh()) this.set({ busy: false });
    }
  }
}
