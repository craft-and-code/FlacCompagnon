import { PlaybackEvidence } from "./PlaybackEvidence";
import type { PlaybackEvidence as Evidence } from "./playback-evidence";
import { Show } from "solid-js";
import type { DspFeedback as Feedback } from "./dsp-feedback";
import "./EffectsEditor.css";
export function DspFeedback(props: {
  evidence?: Evidence | null | undefined;
  value: Feedback | null | undefined;
  error?: string | undefined;
  label?: ((s: string) => string) | undefined;
}) {
  const label = (s: string) => props.label?.(s) ?? s;
  const db = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(1));
  const pair = (v: (number | null)[]) => v.map(db).join(" / ");
  return (
    <section class="dsp-feedback" aria-label={label("Produced DSP feedback")}>
      <PlaybackEvidence value={props.evidence} label={label} />
      <h4>{label("Produced DSP feedback")}</h4>
      <Show when={props.error}>
        <p role="alert">{props.error}</p>
      </Show>
      <Show
        when={props.value}
        fallback={
          <p>{label("DSP feedback is available during PCM playback with the current engine.")}</p>
        }
      >
        {(d) => (
          <>
            <p>
              {label(
                "Generated PCM may lead listening by the queue depth. Input includes local source gain and volume; output follows protection.",
              )}
            </p>
            <Show when={(d().output_channels ?? 2) > 2}>
              <p>{label("Meters show the front pair; the limiter covers all output channels.")}</p>
            </Show>
            <dl>
              <dt>{label("DSP output channels")}</dt>
              <dd>{d().output_channels ?? 2}</dd>
              <dt>{label("DSP input RMS L/R")}</dt>
              <dd>{pair(d().input_rms_dbfs)} dBFS</dd>
              <dt>{label("DSP output RMS L/R")}</dt>
              <dd>{pair(d().output_rms_dbfs)} dBFS</dd>
              <dt>{label("Maximum input sample peak L/R")}</dt>
              <dd>{pair(d().input_peak_dbfs)} dBFS</dd>
              <dt>{label("Maximum output sample peak L/R")}</dt>
              <dd>{pair(d().output_peak_dbfs)} dBFS</dd>
              <dt>{label("Applied local source gain")}</dt>
              <dd>{db(d().source_gain_db)} dB</dd>
              <dt>{label("Applied local volume")}</dt>
              <dd>{db(d().volume_db)} dB</dd>
              <dt>{label("Preventive attenuation")}</dt>
              <dd>
                {db(d().preventive_headroom_db)} dB
                <Show when={d().preventive_headroom_db !== null}>
                  {" · "}
                  {label(d().measured_peak ? "Measured source peak" : "Conservative source peak")}
                </Show>
              </dd>
              <dt>{label("Final guard interventions")}</dt>
              <dd>{d().guarded_samples}</dd>
              <Show when={d().live_filter_headroom_db !== undefined}>
                <dt>{label("Live filter target headroom")}</dt>
                <dd>{(d().live_filter_headroom_db ?? 0).toFixed(2)} dB</dd>
              </Show>
              <Show when={(d().filter_transition_frames ?? 0) > 0}>
                <dt>{label("Filter transition remaining")}</dt>
                <dd>
                  {d().filter_transition_frames} {label("frames")}
                </dd>
              </Show>
              <dt>{label("Limiter latency")}</dt>
              <dd>{((d().limiter_latency_frames * 1000) / d().sample_rate).toFixed(2)} ms</dd>
              <dt>{label("Convolution processing quantum")}</dt>
              <dd>
                {d().convolution_quantum_frames} {label("frames")}
              </dd>
              <dt>{label("Final convolution tail")}</dt>
              <dd>
                {d().convolution_tail_frames} {label("frames")}
              </dd>
              <Show when={d().limiter}>
                {(p) => (
                  <>
                    <dt>{label("Limiter reduction / maximum")}</dt>
                    <dd>
                      {db(p().reduction_db)} / {db(p().maximum_reduction_db)} dB
                    </dd>
                    <dt>{label("Maximum true peak before / after limiter")}</dt>
                    <dd>
                      {db(p().input_peak_dbtp)} / {db(p().output_peak_dbtp)} dBTP
                    </dd>
                  </>
                )}
              </Show>
            </dl>
            <p>
              {label(
                "RMS: 100 ms exponential window. Peaks and reductions are observations since opening. Device and DAC queues are not measured.",
              )}
            </p>
          </>
        )}
      </Show>
    </section>
  );
}
