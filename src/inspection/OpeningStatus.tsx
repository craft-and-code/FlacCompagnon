import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { fmtDuration, fmtSize } from "../format";
import type { FileAnalysis } from "../types";
import {
  decodeRate,
  OPEN_STEPS,
  openingStageLabel,
  readRate,
  stepIndex,
  stepShare,
  type OpenStep,
} from "./openingSteps";
import "./OpeningStatus.css";

const STATUS_DELAY_MS = 150;

export function OpeningStatus(props: {
  step: OpenStep;
  since: number;
  stageSince: number;
  track: FileAnalysis;
  fast: boolean;
}) {
  const [now, setNow] = createSignal(performance.now());
  const timer = setInterval(() => setNow(performance.now()), 200);
  onCleanup(() => clearInterval(timer));

  const elapsedMs = () => Math.max(0, now() - props.since);
  const stageSeconds = () => Math.max(0, (now() - props.stageSince) / 1000);
  const current = () => stepIndex(props.step);
  const label = () => openingStageLabel(props.step);
  const share = () => stepShare(props.step);
  const percent = () => {
    const value = share();
    return value == null ? undefined : Math.floor(value * 100);
  };
  const read = createMemo(() => readRate(props.step, stageSeconds()));
  const decode = createMemo(() => decodeRate(props.step, props.track.duration_secs, stageSeconds()));
  const count = () => {
    const reading = read();
    if (reading?.total) return `${fmtSize(reading.done)} / ${fmtSize(reading.total)}`;
    const done = share();
    const duration = props.track.duration_secs;
    if (props.step.stage === "decoding" && done != null && duration > 0) {
      return `${fmtDuration(done * duration)} / ${fmtDuration(duration)}`;
    }
  };
  const remaining = () => {
    const seconds = read()?.remaining ?? decode()?.remaining;
    if (seconds != null && Number.isFinite(seconds) && seconds > 0) {
      return `About ${Math.ceil(seconds)} s left`;
    }
  };
  const statusLine = () => [count(), remaining()].filter(Boolean).join(" · ");

  const facts = () => {
    const file = props.track;
    const rate = `${(file.sample_rate / 1000).toFixed(1)} kHz`;
    return [
      file.format,
      file.declared_bits ? `${file.declared_bits}-bit / ${rate}` : rate,
      file.channels === 1 ? "mono" : file.channels === 2 ? "stereo" : `${file.channels} channels`,
      fmtDuration(file.duration_secs),
      file.size_bytes ? fmtSize(file.size_bytes) : null,
    ].filter(Boolean).join(" · ");
  };
  function stepDetail(index: number, fallback: string) {
    if (index !== current()) return index < current() ? "Done" : fallback;
    const bytesPerSecond = read()?.perSecond;
    if (bytesPerSecond) return `${fmtSize(Math.max(1, Math.round(bytesPerSecond)))}/s`;
    const speed = decode()?.speed;
    return speed ? `×${speed.toFixed(speed < 10 ? 1 : 0)} real time` : fallback;
  }

  return (
    <section class="opening-status" aria-label="Opening the track">
      <Show when={elapsedMs() >= STATUS_DELAY_MS}>
        <div class="opening-status-content">
          <div class="opening-status-head">
            <strong role="status">{label()}</strong>
            <Show when={percent() != null}>
              <span class="opening-status-percent" aria-hidden="true">{percent()}%</span>
            </Show>
          </div>
          <div
            class="opening-status-bar"
            role="progressbar"
            aria-label={label()}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent()}
          >
            <span style={{ width: percent() == null ? undefined : `${percent()}%` }} />
          </div>
          <Show when={statusLine()}>
            {(line) => <span class="opening-status-timing muted">{line()}</span>}
          </Show>
          <div class="opening-status-details">
            <div class="opening-status-footer">
              <p class="opening-status-facts">{facts()}</p>
              <span class="muted">Elapsed {(elapsedMs() / 1000).toFixed(1)} s</span>
            </div>
            <ol class="stage-list">
              <For each={OPEN_STEPS}>
                {(step, index) => (
                  <li
                    data-state={index() < current() ? "done" : index() === current() ? "active" : "waiting"}
                    aria-current={index() === current() ? "step" : undefined}
                  >
                    <span>{step.label}</span>
                    <span class="muted">
                      {stepDetail(index(), step.stage === "decoding" ? decoderNote(props.fast) : step.detail)}
                    </span>
                  </li>
                )}
              </For>
            </ol>
          </div>
        </div>
      </Show>
    </section>
  );
}

const decoderNote = (fast: boolean) =>
  fast ? "the Fast spectrogram is drawn in the same pass" : "the Normal spectrogram uses overlapping windows";
