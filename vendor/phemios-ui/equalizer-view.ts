/** Optional host telemetry, retained for editor API compatibility without a backdrop. */
export interface EqualizerAudio {
  playing: boolean;
  levels: readonly number[];
}
import type { RoomControls } from "./RoomCorrection";
import type { SourceView } from "./SourceChannels";
import { parseEffectsView, type EffectsView } from "./effects-view";
/** Data projected by Aède; no filter or parameter-coordinate mathematics lives here. */
export interface PointHandle {
  band: number;
  x: number;
  y: number;
  curve_y?: number;
  move_x: boolean;
  move_y: boolean;
  adjust_q: boolean;
  clipped: boolean;
  q_left?: number | null;
  q_right?: number | null;
}
export interface CorrectionView {
  metadata: Record<string, string | string[] | null>;
  user_edited: boolean;
}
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
  band_actions?: boolean;
  rebase_edits?: boolean;
  room?: RoomControls;
  source_channels?: SourceView;
  version: number;
  editor_version?: number;
  effects?: EffectsView;
  autoeq_catalogue?: {
    version: number;
    revision: string;
    page_size: number;
    max_query_bytes: number;
  };
  max_import_bytes?: number;
  has_impulse?: boolean;
  preamp_db?: number;
  corrections?: (CorrectionView | null)[];
  handles?: PointHandle[][];
  equalizer: EqControls;
  modes: string[];
  kinds: string[];
  gain_kinds: string[];
  default_band: EqBand;
  limits: Record<"frequency_hz" | "gain_db" | "q" | "band_count", [number, number]> & {
    preamp_db?: [number, number];
  };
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
export function parseView(text: string): EqView {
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
  if (
    value.handles !== undefined &&
    (!Array.isArray(value.handles) ||
      value.handles.length !== 2 ||
      !value.handles.every(
        (channel, c) =>
          Array.isArray(channel) &&
          channel.length <= 32 &&
          channel.every(
            (h) =>
              Number.isInteger(h.band) &&
              h.band >= 0 &&
              h.band < value.response.channels[c]!.bands.length &&
              [h.x, h.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
              [h.move_x, h.move_y, h.adjust_q, h.clipped].every((v) => typeof v === "boolean") &&
              [h.curve_y, h.q_left, h.q_right].every(
                (v) =>
                  v == null || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1),
              ),
          ),
      ))
  )
    throw Error("Invalid equalizer parameter handles.");
  if (value.rebase_edits !== undefined && typeof value.rebase_edits !== "boolean")
    throw Error("Invalid equalizer editing capabilities.");
  if (value.band_actions !== undefined && typeof value.band_actions !== "boolean")
    throw Error("Invalid equalizer editing capabilities.");
  if (value.effects !== undefined) parseEffectsView(value.effects);
  return value;
}

export function parseReply(text: string): { document: string; view: EqView } {
  if (text.length > 8 * 1024 * 1024) throw Error("Profile editor reply exceeds 8 MiB.");
  const result = JSON.parse(text);
  if (
    result?.version !== 1 ||
    !result.profile ||
    typeof result.profile !== "object" ||
    Array.isArray(result.profile)
  )
    throw Error("Profile editing requires the current Aède core.");
  const document = JSON.stringify(result.profile);
  if (document.length > 4 * 1024 * 1024) throw Error("Profile exceeds 4 MiB.");
  return { document, view: parseView(JSON.stringify(result.view)) };
}

/** Display stored f32 controls without exposing binary conversion noise; data stays unchanged. */
export function formatEqualizerNumber(value: number | undefined): string {
  return value === undefined ? "?" : String(Number(value.toPrecision(7)));
}
