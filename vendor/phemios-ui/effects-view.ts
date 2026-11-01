/** Renderer data only; ranges and prepared filter responses come from Aède. */
export interface CrossfeedConfig {
  delay_us?: number;
  slope_db_oct?: number;
  cutoff_hz: number;
  feed_db: number;
  direct_db: number | null;
}
export interface ImpulseView {
  source_rate: number;
  source_channels: number;
  source_frames: number;
  output_rate: number;
  output_frames: number;
  adaptation_delay_ms: number;
  leading_silence_frames: number[];
  dominant_tap_frames: number[];
  peak_bound: number;
  envelope: [number, number, number[], number[]][];
  frequencies_hz: number[];
  magnitude_db: number[][];
}
export interface EffectsView {
  render?: { target_lufs: number; output_rate: number | null; quality: string; buffer_ms: number };
  render_limits?: {
    target_lufs: [number, number];
    output_rates: number[];
    quality: string[];
    buffer_ms: [number, number];
  };
  normalize?: string;
  normalization_modes?: string[];
  equalizer_compensation?: boolean;
  equalizer_compensation_db?: number;
  slopes_db_oct?: number[];
  version: number;
  sample_rate: number;
  crossfeed: number;
  crossfeed_config: CrossfeedConfig;
  crossfeed_preset_id: string | null;
  direct_attenuation_db: number;
  high_cutoff_hz: number;
  crossfeed_presets: { id: string; config: CrossfeedConfig }[];
  limits: Record<"cutoff_hz" | "feed_db" | "direct_db" | "strength", [number, number]> & {
    delay_us?: [number, number];
  };
  true_peak: boolean;
  ceiling_db: number;
  ceiling_db_limits: [number, number];
  limiter_latency_frames: number;
  limiter_latency_ms: number;
  reserve_db: number;
  filter_bound_db: number;
  target_lufs: number;
  impulse: ImpulseView | null;
}
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numbers = (v: unknown, count: number): v is number[] =>
  Array.isArray(v) && v.length === count && v.every(finite);
export function parseEffectsView(value: unknown): EffectsView {
  const v = value as EffectsView;
  const config = (c: CrossfeedConfig) =>
    c && finite(c.cutoff_hz) && finite(c.feed_db) && (c.direct_db === null || finite(c.direct_db));
  if (
    v?.version !== 1 ||
    !config(v.crossfeed_config) ||
    !finite(v.crossfeed) ||
    !finite(v.sample_rate) ||
    !v.limits ||
    !["cutoff_hz", "feed_db", "direct_db", "strength"].every((k) =>
      numbers(v.limits[k as keyof EffectsView["limits"]], 2),
    ) ||
    !Array.isArray(v.crossfeed_presets) ||
    v.crossfeed_presets.length > 16 ||
    !v.crossfeed_presets.every((p) => typeof p.id === "string" && config(p.config)) ||
    typeof v.true_peak !== "boolean" ||
    !numbers(v.ceiling_db_limits, 2) ||
    ![
      v.ceiling_db,
      v.direct_attenuation_db,
      v.high_cutoff_hz,
      v.limiter_latency_frames,
      v.limiter_latency_ms,
      v.reserve_db,
      v.filter_bound_db,
      v.target_lufs,
    ].every(finite)
  )
    throw Error("DSP inspection requires the current Aède core.");
  if (
    v.crossfeed_config.delay_us !== undefined ||
    v.crossfeed_config.slope_db_oct !== undefined ||
    v.equalizer_compensation !== undefined ||
    v.slopes_db_oct !== undefined
  ) {
    if (
      !finite(v.crossfeed_config.delay_us) ||
      !Number.isInteger(v.crossfeed_config.slope_db_oct) ||
      !numbers(v.limits.delay_us, 2) ||
      !Array.isArray(v.slopes_db_oct) ||
      v.slopes_db_oct.length < 1 ||
      v.slopes_db_oct.length > 16 ||
      !v.slopes_db_oct.every(Number.isSafeInteger) ||
      !v.slopes_db_oct.includes(v.crossfeed_config.slope_db_oct ?? -1) ||
      typeof v.equalizer_compensation !== "boolean" ||
      !finite(v.equalizer_compensation_db)
    )
      throw Error("Invalid shared crossfeed/level controls.");
  }
  const ir = v.impulse;
  if (
    ir !== null &&
    (!ir ||
      ![
        ir.source_rate,
        ir.source_channels,
        ir.source_frames,
        ir.output_rate,
        ir.output_frames,
        ir.adaptation_delay_ms,
        ir.peak_bound,
      ].every(finite) ||
      ir.source_frames < 1 ||
      ir.source_frames > 65536 ||
      ir.output_frames < 1 ||
      ir.output_frames > 65536 ||
      !numbers(ir.leading_silence_frames, 2) ||
      !numbers(ir.dominant_tap_frames, 2) ||
      !Array.isArray(ir.envelope) ||
      ir.envelope.length < 1 ||
      ir.envelope.length > 256 ||
      !ir.envelope.every(
        (b) =>
          b.length === 4 && finite(b[0]) && finite(b[1]) && numbers(b[2], 2) && numbers(b[3], 2),
      ) ||
      !Array.isArray(ir.frequencies_hz) ||
      ir.frequencies_hz.length < 16 ||
      ir.frequencies_hz.length > 512 ||
      !ir.frequencies_hz.every((f) => finite(f) && f > 0) ||
      !Array.isArray(ir.magnitude_db) ||
      ir.magnitude_db.length !== 2 ||
      !ir.magnitude_db.every((c) => numbers(c, ir.frequencies_hz.length)))
  )
    throw Error("Invalid shared IR inspection.");
  if (v.render || v.render_limits || v.normalization_modes) {
    const r = v.render,
      l = v.render_limits;
    if (
      !r ||
      !l ||
      !finite(r.target_lufs) ||
      !(r.output_rate === null || Number.isSafeInteger(r.output_rate)) ||
      typeof r.quality !== "string" ||
      !Number.isSafeInteger(r.buffer_ms) ||
      !numbers(l.target_lufs, 2) ||
      !numbers(l.buffer_ms, 2) ||
      !Array.isArray(l.output_rates) ||
      !l.output_rates.every(Number.isSafeInteger) ||
      !Array.isArray(l.quality) ||
      !l.quality.every((q) => typeof q === "string") ||
      !Array.isArray(v.normalization_modes) ||
      !v.normalization_modes.every((q) => typeof q === "string") ||
      !v.normalization_modes.includes(v.normalize ?? "")
    )
      throw new Error("Invalid playback settings");
  }
  return v;
}
