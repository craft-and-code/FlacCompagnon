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
  private cancelledOwner: number | null = null;
  private captureId: string | null = null;
  state = initial();
  constructor(
    private host: {
      service: (r: Record<string, unknown>) => Promise<string>;
      measured: (text: string, source: string, speaker: number) => void;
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
  private async run(
    work: (fresh: () => boolean) => Promise<void>,
    captureId: string | null = null,
  ) {
    if (this.state.busy) return;
    const owner = ++this.epoch,
      fresh = () => owner === this.epoch && owner !== this.cancelledOwner;
    this.captureId = captureId;
    this.set({ busy: true, capturing: captureId !== null, error: "" });
    this.host.busy(true);
    try {
      await work(fresh);
    } catch (e) {
      if (fresh()) this.set({ error: String(e) });
    } finally {
      if (owner === this.epoch) {
        this.captureId = null;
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
    const id = globalThis.crypto.randomUUID();
    const request = {
      request_id: id,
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
      if (fresh())
        this.host.measured(
          reply.room_measurement.text,
          reply.room_measurement.source,
          request.output_channel,
        );
    }, id);
  }
  cancel() {
    if (this.state.capturing && this.captureId) {
      const owner = this.epoch;
      this.cancelledOwner = owner;
      this.set({ error: "Room measurement cancelled." });
      void this.host.service({ action: "room_cancel", request_id: this.captureId }).catch((e) => {
        if (owner === this.epoch) this.set({ error: String(e) });
      });
    }
  }
}

export interface RoomMeasurement {
  text: string;
  source: string;
  speaker: number | null;
}
/** Imported data can be assigned explicitly; microphone data belongs to its measured speaker. */
export function measurementForSpeaker(value: RoomMeasurement, speaker: number): RoomMeasurement {
  return value.speaker === null || value.speaker === speaker
    ? value
    : { text: "", source: "user_import", speaker: null };
}
