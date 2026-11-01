/** Observed generated PCM, distinct from the device-consumed clock and from analysis reports. */
export interface DspFeedback {
  version: number;
  stage: "produced_pcm";
  sample_rate: number;
  output_channels?: number;
  input_frames: number;
  output_frames: number;
  input_rms_dbfs: (number | null)[];
  output_rms_dbfs: (number | null)[];
  input_peak_dbfs: (number | null)[];
  output_peak_dbfs: (number | null)[];
  volume_db: number | null;
  source_gain_db: number | null;
  preventive_headroom_db: number | null;
  measured_peak: boolean;
  guarded_samples: number;
  limiter_latency_frames: number;
  filter_transition_frames?: number;
  live_filter_headroom_db?: number;
  convolution_quantum_frames: number;
  convolution_tail_frames: number;
  limiter: {
    reduction_db: number;
    maximum_reduction_db: number;
    input_peak_dbtp: number | null;
    output_peak_dbtp: number | null;
  } | null;
}
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const db = (v: unknown) => v === null || finite(v);
export function parseDspFeedback(value: unknown): DspFeedback | null {
  if (value == null) return null;
  const v = value as DspFeedback;
  if (
    v.version !== 1 ||
    v.stage !== "produced_pcm" ||
    (v.output_channels !== undefined &&
      (!Number.isInteger(v.output_channels) || v.output_channels < 2 || v.output_channels > 8)) ||
    !finite(v.sample_rate) ||
    v.sample_rate < 8000 ||
    v.sample_rate > 384000 ||
    ![
      v.input_frames,
      v.output_frames,
      v.guarded_samples,
      v.limiter_latency_frames,
      v.convolution_quantum_frames,
      v.convolution_tail_frames,
    ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    ![v.volume_db, v.source_gain_db, v.preventive_headroom_db].every(db) ||
    (v.filter_transition_frames !== undefined &&
      (!Number.isSafeInteger(v.filter_transition_frames) || v.filter_transition_frames < 0)) ||
    (v.live_filter_headroom_db !== undefined &&
      (!finite(v.live_filter_headroom_db) || v.live_filter_headroom_db > 0)) ||
    typeof v.measured_peak !== "boolean" ||
    ![v.input_rms_dbfs, v.output_rms_dbfs, v.input_peak_dbfs, v.output_peak_dbfs].every(
      (a) => Array.isArray(a) && a.length === 2 && a.every(db),
    ) ||
    (v.limiter !== null &&
      (!v.limiter ||
        ![v.limiter.reduction_db, v.limiter.maximum_reduction_db].every(finite) ||
        ![v.limiter.input_peak_dbtp, v.limiter.output_peak_dbtp].every(db)))
  )
    throw Error("Invalid shared DSP feedback.");
  return v;
}
