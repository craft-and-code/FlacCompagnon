export interface PlaybackEvidence {
  version: number;
  source: {
    codec: string;
    scope: string;
    decoded_frames: number;
    completed: boolean;
    structure: string;
    container_checksum: string;
    decoded_digest: {
      algorithm: "md5";
      status: string;
      expected: string | null;
      actual: string | null;
    };
  } | null;
  transport: {
    algorithm: "sha256";
    scope: "received_f32le_before_client_dsp" | "received_f64le_before_client_dsp";
    status: string;
    epoch: number;
    frames: number;
    actual: string;
    expected: string | null;
  } | null;
  output: {
    sample_rate: number;
    capacity_frames: number;
    queued_frames: number;
    underrun_frames: number;
    driver_xruns: number;
    device_latency?: {
      scope: "driver_callback_to_playback";
      delay_ms: number;
      callback_frames: number;
      callback_ms: number;
    } | null;
  } | null;
}
export function parsePlaybackEvidence(value: unknown): PlaybackEvidence | null {
  if (value == null) return null;
  const v = value as PlaybackEvidence;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const status = (s: unknown) =>
    typeof s === "string" &&
    ["pending", "verified", "missing_reference", "unsupported", "failed", "partial"].includes(s);
  const hex = (s: unknown, n: number) =>
    s === null || (typeof s === "string" && s.length === n && /^[a-fA-F0-9]+$/.test(s));
  if (
    v?.version !== 1 ||
    !(
      v.source === null ||
      (v.source &&
        typeof v.source.codec === "string" &&
        ["audio_stream", "image_selection"].includes(v.source.scope) &&
        count(v.source.decoded_frames) &&
        typeof v.source.completed === "boolean" &&
        status(v.source.structure) &&
        status(v.source.container_checksum) &&
        v.source.decoded_digest &&
        v.source.decoded_digest.algorithm === "md5" &&
        status(v.source.decoded_digest.status) &&
        hex(v.source.decoded_digest.expected, 32) &&
        hex(v.source.decoded_digest.actual, 32))
    ) ||
    !(
      v.transport === null ||
      (v.transport &&
        v.transport.algorithm === "sha256" &&
        ["received_f32le_before_client_dsp", "received_f64le_before_client_dsp"].includes(
          v.transport.scope,
        ) &&
        status(v.transport.status) &&
        count(v.transport.epoch) &&
        count(v.transport.frames) &&
        typeof v.transport.actual === "string" &&
        hex(v.transport.actual, 64) &&
        hex(v.transport.expected, 64))
    ) ||
    !(
      v.output === null ||
      (v.output &&
        [
          v.output.sample_rate,
          v.output.capacity_frames,
          v.output.queued_frames,
          v.output.underrun_frames,
          v.output.driver_xruns,
        ].every(count) &&
        v.output.sample_rate > 0 &&
        v.output.capacity_frames >= v.output.queued_frames &&
        (v.output.device_latency == null ||
          (v.output.device_latency.scope === "driver_callback_to_playback" &&
            Number.isFinite(v.output.device_latency.delay_ms) &&
            v.output.device_latency.delay_ms > 0 &&
            v.output.device_latency.delay_ms <= 10000 &&
            count(v.output.device_latency.callback_frames) &&
            v.output.device_latency.callback_frames > 0 &&
            Number.isFinite(v.output.device_latency.callback_ms) &&
            v.output.device_latency.callback_ms > 0)))
    )
  )
    throw new Error("Invalid playback evidence");
  return v;
}
