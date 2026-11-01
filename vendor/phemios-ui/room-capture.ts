export interface MeasurementDevices {
  inputs: { id: string; name: string }[];
  outputs: { id: string; name: string }[];
}
export interface CaptureState {
  devices: MeasurementDevices | null;
  busy: boolean;
  capturing: boolean;
  calibration: string;
  error: string;
}
const initial = (): CaptureState => ({
  devices: null,
  busy: false,
  capturing: false,
  calibration: "",
  error: "",
});
/** Owns asynchronous capture replies, including cancellation while the native job is busy. */
export class RoomCaptureController {
  private epoch = 0;
  state = initial();
  constructor(
    private host: {
      service: (r: Record<string, unknown>) => Promise<string>;
      measured: (text: string, source: string) => void;
      busy: (b: boolean) => void;
    },
    private publish: (s: CaptureState) => void,
  ) {}
  private set(patch: Partial<CaptureState>) {
    this.state = { ...this.state, ...patch };
    this.publish(this.state);
  }
  retire() {
    this.cancel();
    this.epoch++;
    this.state = initial();
    this.publish(this.state);
    this.host.busy(false);
  }
  private async run(work: (fresh: () => boolean) => Promise<void>, capture = false) {
    if (this.state.busy) return;
    const owner = ++this.epoch,
      fresh = () => owner === this.epoch;
    this.set({ busy: true, capturing: capture, error: "" });
    this.host.busy(true);
    try {
      await work(fresh);
    } catch (e) {
      if (fresh()) this.set({ error: String(e) });
    } finally {
      if (fresh()) {
        this.set({ busy: false, capturing: false });
        this.host.busy(false);
      }
    }
  }
  async devices() {
    await this.run(async (fresh) => {
      const reply = JSON.parse(await this.host.service({ action: "room_devices" })) as {
        version: number;
        room_devices: MeasurementDevices;
      };
      const valid = (v: unknown) =>
        Array.isArray(v) &&
        v.length <= 1024 &&
        v.every((v: unknown) => {
          const d = v as { id?: unknown; name?: unknown };
          return (
            typeof d?.id === "string" &&
            d.id.length <= 2048 &&
            typeof d.name === "string" &&
            d.name.length <= 4096
          );
        });
      if (
        reply.version !== 1 ||
        !valid(reply.room_devices?.inputs) ||
        !valid(reply.room_devices?.outputs)
      )
        throw Error("Invalid measurement device inventory.");
      if (fresh()) this.set({ devices: reply.room_devices });
    });
  }
  async calibration(read: () => Promise<string>) {
    await this.run(async (fresh) => {
      const text = await read();
      if (text.length > 256 * 1024) throw Error("Measurement exceeds 256 KiB.");
      if (fresh()) this.set({ calibration: text });
    });
  }
  clearCalibration() {
    if (!this.state.busy) this.set({ calibration: "" });
  }
  async capture(settings: {
    input: string;
    output: string;
    input_channel: number;
    output_channel: number;
  }) {
    const request = {
      action: "room_capture",
      ...settings,
      ...(this.state.calibration.trim() ? { calibration: this.state.calibration } : {}),
    };
    await this.run(async (fresh) => {
      const reply = JSON.parse(await this.host.service(request)) as {
        version: number;
        room_measurement: { text: string; source: string };
      };
      if (
        reply.version !== 1 ||
        typeof reply.room_measurement?.text !== "string" ||
        reply.room_measurement.text.length > 256 * 1024 ||
        typeof reply.room_measurement.source !== "string"
      )
        throw Error("Invalid microphone measurement reply.");
      if (fresh()) this.host.measured(reply.room_measurement.text, reply.room_measurement.source);
    }, true);
  }
  cancel() {
    if (this.state.capturing) {
      const owner = this.epoch;
      void this.host.service({ action: "room_cancel" }).catch((e) => {
        if (owner === this.epoch) this.set({ error: String(e) });
      });
    }
  }
}
