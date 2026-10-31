import { Show } from "solid-js";
import type { PlaybackEvidence as Evidence } from "./playback-evidence";
export function PlaybackEvidence(props: {
  value: Evidence | null | undefined;
  label: (s: string) => string;
}) {
  return (
    <Show when={props.value}>
      {(v) => (
        <section aria-label={props.label("Playback integrity and reserve")}>
          <h4>{props.label("Playback integrity and reserve")}</h4>
          <dl>
            <Show
              when={v().source}
              fallback={<p>{props.label("Source verification is unavailable for this route.")}</p>}
            >
              {(s) => (
                <>
                  <dt>
                    {props.label("Decoded source structure")}: {s().codec}
                  </dt>
                  <dd>
                    {props.label(s().structure)} · {props.label(s().scope)}
                  </dd>
                  <dt>{props.label("Decoded audio frame checksums")}</dt>
                  <dd>{props.label(s().container_checksum)}</dd>
                  <dt>{props.label("Original PCM MD5")}</dt>
                  <dd>{props.label(s().decoded_digest.status)}</dd>
                </>
              )}
            </Show>
            <Show
              when={v().transport}
              fallback={
                <p>{props.label("No transport comparison is available for this route.")}</p>
              }
            >
              {(t) => (
                <>
                  <dt>{props.label("Received PCM SHA-256 before DSP")}</dt>
                  <dd>
                    {props.label(t().status)} · {t().frames} {props.label("frames")} ·{" "}
                    {props.label("epoch")} {t().epoch}
                  </dd>
                </>
              )}
            </Show>
            <Show when={v().output}>
              {(o) => (
                <>
                  <dt>{props.label("Queued / capacity (ms)")}</dt>
                  <dd>
                    {((1000 * o().queued_frames) / o().sample_rate).toFixed(0)} /{" "}
                    {((1000 * o().capacity_frames) / o().sample_rate).toFixed(0)}
                  </dd>
                  <Show when={o().device_latency}>
                    {(latency) => (
                      <>
                        <dt>{props.label("Driver output delay estimate (ms)")}</dt>
                        <dd>{latency().delay_ms.toFixed(2)}</dd>
                        <dt>{props.label("Device callback block (ms)")}</dt>
                        <dd>{latency().callback_ms.toFixed(2)}</dd>
                      </>
                    )}
                  </Show>
                  <dt>{props.label("Missing source frames / driver underruns")}</dt>
                  <dd>
                    {o().underrun_frames} / {o().driver_xruns}
                  </dd>
                </>
              )}
            </Show>
          </dl>
          <p>
            {props.label(
              "Integrity scopes are separate. Unsupported or missing references are not verified. Queue counters do not measure DAC output.",
            )}
          </p>
        </section>
      )}
    </Show>
  );
}
