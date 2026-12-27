/** Draft ownership and command sequencing only; Aède owns every edit policy. */
import { parseView, parseReply, type EqControls, type EqView } from "./equalizer-view";
export type { EqBand, EqControls, EqView, PointHandle } from "./equalizer-view";
export interface EqEditorState {
  document: string | null;
  view: EqView | null;
  busy: boolean;
  inspecting: boolean;
  gesturing: boolean;
  dirty: boolean;
  error: string;
  rate: number;
}
interface Host {
  scope: () => unknown;
  disabled: () => boolean;
  read: () => Promise<string>;
  inspect: (text: string, rate: number) => Promise<string>;
  commit: (text: string, baseline?: string, rate?: number) => void | Promise<void>;
  live?: (() => boolean) | undefined;
  operate?: ((text: string, request: string) => Promise<string>) | undefined;
}
const initial = (rate = 48000): EqEditorState => ({
  document: null,
  view: null,
  busy: false,
  inspecting: false,
  gesturing: false,
  dirty: false,
  error: "",
  rate,
});
type Command = {
  run: (base: EqEditorState) => Promise<{ document: string; view: EqView; rate?: number }>;
  dirty: boolean;
  live?: boolean;
  requiresApply?: boolean;
  key?: string | undefined;
};
/** Last owner wins at every native boundary, including cancellable pointer previews. */
export class EqualizerController {
  private epoch = 0;
  private queued: Command[] = [];
  private current = initial();
  private serial = 0;
  private baseline: string | null = null;
  private requiresApply = false;
  private gesture: {
    id: number;
    scope: unknown;
    snapshot: EqEditorState;
    baseline: string;
    requiresApply: boolean;
  } | null = null;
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
  retire(keepView = false) {
    this.epoch++;
    this.queued = [];
    this.gesture = null;
    const view = keepView ? this.current.view : null;
    this.current = { ...initial(this.current.rate), view };
    this.baseline = null;
    this.requiresApply = false;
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
    this.gesture = null;
    const fresh = this.ticket();
    this.set({ busy: true, inspecting: false, error: "" });
    try {
      const document = await this.host.read();
      if (!fresh()) return;
      const view = parseView(await this.host.inspect(document, this.current.rate));
      if (fresh()) {
        this.baseline = document;
        this.requiresApply = false;
        this.set({ document, view, dirty: false });
      }
    } catch (error) {
      if (fresh()) this.set({ error: String(error) });
    } finally {
      if (fresh()) this.set({ busy: false });
    }
  }
  private async enqueue(command: Command) {
    if (
      this.host.disabled() ||
      !this.current.view ||
      !this.current.document ||
      (this.current.busy && !this.current.inspecting)
    )
      return;
    const last = this.queued[this.queued.length - 1];
    if (command.key && last?.key === command.key) this.queued[this.queued.length - 1] = command;
    else this.queued.push(command);
    if (this.current.busy) return;
    while (this.queued.length) {
      const next = this.queued.shift()!;
      const fresh = this.ticket(),
        base = this.current;
      this.set({ busy: true, inspecting: true, error: "" });
      try {
        const result = await next.run(base);
        if (!fresh()) return;
        this.set({ ...result, dirty: base.dirty || next.dirty });
        // Failed live writes remain retryable; advanced/import drafts still require Apply.
        this.requiresApply =
          next.requiresApply ?? (this.requiresApply || (next.dirty && !next.live));
        if (next.live && this.host.live?.() && !this.requiresApply) await this.commit(fresh);
      } catch (error) {
        if (fresh()) this.set({ error: String(error) });
      }
      if (!fresh()) return;
      if (!this.queued.length) this.set({ busy: false, inspecting: false });
    }
  }
  async edit(change: (eq: EqControls, view: EqView) => void, key?: string) {
    if (this.gesture) return;
    await this.enqueue({
      dirty: true,
      live: true,
      key,
      run: async (base) => {
        const equalizer = structuredClone(base.view!.equalizer);
        change(equalizer, base.view!);
        const profile = JSON.parse(base.document!);
        profile.equalizer = equalizer;
        const document = JSON.stringify(profile);
        return { document, view: parseView(await this.host.inspect(document, base.rate)) };
      },
    });
  }
  /** Read-only service request; failed/stale searches never replace or invalidate a DSP draft. */
  async query(operation: Record<string, unknown>): Promise<string | null> {
    if (this.host.disabled() || this.current.busy || this.gesture || !this.current.document)
      return null;
    const fresh = this.ticket(),
      document = this.current.document;
    const request = JSON.stringify(structuredClone(operation));
    this.set({ busy: true });
    try {
      if (!this.host.operate) throw Error("Profile editing requires the current Aède core.");
      const result = await this.host.operate(document, request);
      return fresh() ? result : null;
    } catch (error) {
      if (fresh()) throw error;
      return null;
    } finally {
      if (fresh()) this.set({ busy: false });
    }
  }
  async operation(operation: Record<string, unknown>, key?: string) {
    const captured = structuredClone(operation);
    await this.enqueue({
      dirty: true,
      live: typeof captured.action === "string" && captured.action.startsWith("equalizer_"),
      key,
      run: async (base) => {
        if (!this.host.operate) throw Error("Profile editing requires the current Aède core.");
        return parseReply(
          await this.host.operate(
            base.document!,
            JSON.stringify({ ...captured, sample_rate: base.rate }),
          ),
        );
      },
    });
  }
  beginGesture(): number | null {
    if (this.current.busy || this.gesture || !this.current.document || this.host.disabled())
      return null;
    const id = ++this.serial;
    this.gesture = {
      id,
      scope: this.host.scope(),
      snapshot: this.current,
      baseline: this.baseline ?? this.current.document,
      requiresApply: this.requiresApply,
    };
    this.set({ gesturing: true });
    return id;
  }
  async point(id: number, operation: Record<string, unknown>) {
    if (this.gesture?.id !== id) return;
    await this.operation(operation, `point:${id}`);
  }
  endGesture(id: number, cancel = false) {
    const gesture = this.gesture;
    if (gesture?.id !== id) return;
    this.gesture = null;
    this.set({ gesturing: false });
    if (cancel) {
      if (gesture.scope !== this.host.scope() || this.host.disabled()) {
        this.retire();
        return;
      }
      if (this.host.live?.()) {
        // An already admitted live edit finishes before its rollback. Do not
        // retire its ticket and allow an older native write to win afterwards.
        this.queued = [];
        void this.enqueue({
          dirty: true,
          live: !gesture.requiresApply,
          requiresApply: gesture.requiresApply,
          run: async () => {
            // A refused live draft was never audible. Cancel to the pre-gesture acknowledgement.
            const document = gesture.requiresApply ? gesture.snapshot.document! : gesture.baseline;
            const view =
              document === gesture.snapshot.document
                ? gesture.snapshot.view!
                : parseView(await this.host.inspect(document, gesture.snapshot.rate));
            return { document, view };
          },
        });
        return;
      }
      this.epoch++;
      this.queued = [];
      this.requiresApply = gesture.requiresApply;
      this.current = { ...gesture.snapshot, busy: false, inspecting: false };
      this.publish(this.current);
    }
  }
  async rate(rate: number) {
    if (this.current.busy || this.host.disabled() || this.gesture) return;
    if (!this.current.view || !this.current.document) {
      this.set({ rate });
      return;
    }
    await this.enqueue({
      dirty: false,
      run: async (base) => ({
        document: base.document!,
        view: parseView(await this.host.inspect(base.document!, rate)),
        rate,
      }),
    });
  }
  private async commit(fresh: () => boolean) {
    const document = this.current.document!;
    await this.host.commit(document, this.baseline ?? document, this.current.rate);
    if (fresh()) {
      this.baseline = document;
      this.requiresApply = false;
      this.set({ dirty: false });
    }
  }
  async apply() {
    if (
      this.current.busy ||
      !this.current.dirty ||
      !this.current.document ||
      this.host.disabled() ||
      this.current.error ||
      this.gesture
    )
      return;
    const fresh = this.ticket();
    this.set({ busy: true, error: "" });
    try {
      await this.commit(fresh);
    } catch (error) {
      if (fresh()) this.set({ error: String(error) });
    } finally {
      if (fresh()) this.set({ busy: false });
    }
  }
}
