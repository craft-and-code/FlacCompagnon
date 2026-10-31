import { render } from "solid-js/web";
import { EffectsEditor } from "../vendor/phemios-ui/EffectsEditor";
import { DspFeedback } from "../vendor/phemios-ui/DspFeedback";
import type { EffectsView } from "../vendor/phemios-ui/effects-view";
/** Protocol fixtures only: these components never compute an audio filter. */
export function mountEffects(root: HTMLElement, requests: Record<string, unknown>[]) {
  const value: EffectsView = {
    version: 1,
    sample_rate: 48000,
    crossfeed: 0.5,
    crossfeed_preset_id: "reference",
    crossfeed_config: { cutoff_hz: 700, feed_db: 4.5, direct_db: null },
    direct_attenuation_db: 2.25,
    high_cutoff_hz: 1000,
    crossfeed_presets: [
      { id: "light", config: { cutoff_hz: 650, feed_db: 9.5, direct_db: null } },
      { id: "reference", config: { cutoff_hz: 700, feed_db: 4.5, direct_db: null } },
    ],
    limits: { cutoff_hz: [300, 2000], feed_db: [3, 15], direct_db: [0.5, 3], strength: [0, 1] },
    true_peak: true,
    ceiling_db: -1,
    ceiling_db_limits: [-24, -0.1],
    limiter_latency_frames: 304,
    limiter_latency_ms: 6.333,
    reserve_db: 0.5,
    filter_bound_db: 8,
    target_lufs: -18,
    impulse: {
      source_rate: 44100,
      source_channels: 1,
      source_frames: 3,
      output_rate: 48000,
      output_frames: 4,
      adaptation_delay_ms: 0.7,
      leading_silence_frames: [1, 1],
      dominant_tap_frames: [1, 1],
      peak_bound: 1.5,
      envelope: [
        [0, 2, [-0.25, -0.25], [0.5, 0.5]],
        [2, 4, [-0.1, -0.1], [0.1, 0.1]],
      ],
      frequencies_hz: [10, 100, 1000, 10000],
      magnitude_db: [
        [0, -1, -3, -6],
        [0, -1, -3, -6],
      ],
    },
  };
  return render(
    () => (
      <EffectsEditor
        view={value}
        disabled={false}
        label={(s) => s}
        operate={(r) => requests.push(r)}
      />
    ),
    root,
  );
}
export function mountFeedback(root: HTMLElement) {
  return render(
    () => (
      <DspFeedback
        value={{
          version: 1,
          stage: "produced_pcm",
          sample_rate: 48000,
          input_frames: 1000,
          output_frames: 1000,
          input_rms_dbfs: [null, null],
          output_rms_dbfs: [-20, -20],
          input_peak_dbfs: [-1, -1],
          output_peak_dbfs: [-2, -2],
          volume_db: -6,
          source_gain_db: -2,
          preventive_headroom_db: -1,
          measured_peak: true,
          guarded_samples: 0,
          limiter_latency_frames: 304,
          convolution_quantum_frames: 256,
          convolution_tail_frames: 99,
          limiter: {
            reduction_db: 2,
            maximum_reduction_db: 3,
            input_peak_dbtp: -0.2,
            output_peak_dbtp: -1,
          },
        }}
      />
    ),
    root,
  );
}
