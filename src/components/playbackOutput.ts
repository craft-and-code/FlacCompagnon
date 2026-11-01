import type { PlaybackOutputSettings } from "../types";
export const PLAYBACK_OUTPUT_KEY = "playbackOutput";
export const defaultPlaybackOutput = (): PlaybackOutputSettings => ({
  mode: "pcm",
  device_id: null,
  dop_compatible: false,
});
export function readPlaybackOutput(value: string | null): PlaybackOutputSettings {
  try {
    const parsed: unknown = JSON.parse(value ?? "null");
    if (!parsed || typeof parsed !== "object") return defaultPlaybackOutput();
    const data = parsed as Record<string, unknown>;
    const id =
      typeof data.device_id === "string" &&
      data.device_id.length <= 4096 &&
      data.device_id.trim() === data.device_id &&
      !/[\u0000-\u001f\u007f-\u009f]/u.test(data.device_id)
        ? data.device_id
        : null;
    return {
      ...(typeof data.profile_json === "string" && data.profile_json.length <= 4 * 1024 * 1024
        ? { profile_json: data.profile_json }
        : {}),
      mode: data.mode === "dop" ? "dop" : data.mode === "integer" ? "integer" : "pcm",
      device_id: id,
      dop_compatible: id != null && data.dop_compatible === true,
    };
  } catch {
    return defaultPlaybackOutput();
  }
}
