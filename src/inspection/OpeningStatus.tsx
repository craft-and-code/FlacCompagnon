import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { fmtDuration, fmtSize } from "../format";
import type { FileAnalysis } from "../types";
import {
  decodedShare,
  decodeRate,
  OPEN_STEPS,
  readRate,
  stepIndex,
  stepShare,
  type OpenStep,
} from "./openingSteps";
import "./OpeningStatus.css";

/** What the inspector is doing while a track opens: each step with a tick
 * once done, reading and decoding as a bar with speed and time left, and the facts of
 * the file being read, instead of a bare "Preparing the signal…". */
export function OpeningStatus(props: {
  step: OpenStep;
  since: number;
  track: FileAnalysis;
  fast: boolean;
}) {
  const [now, setNow] = createSignal(performance.now());
  const timer = setInterval(() => setNow(performance.now()), 200);
  onCleanup(() => clearInterval(timer));
  const elapsed = () => Math.max(0, (now() - props.since) / 1000);
  const current = () => stepIndex(props.step);
  // Speeds are per step: on a slow disk reading the file can take longer
  // than decoding it, and must not drag the decode speed down.
  const stepSince = createMemo((prev?: { index: number; at: number }) => {
    const index = current();
    return prev && prev.index === index ? prev : { index, at: performance.now() };
  });
  const stepSecs = () => Math.max(0, (now() - stepSince().at) / 1000);
  const share = () => stepShare(props.step);
  const rate = () => decodeRate(props.step, props.track.duration_secs, stepSecs());
  const f = () => props.track;
  const facts = () =>
    [
      f().format,
      f().declared_bits
        ? `${f().declared_bits}-bit / ${(f().sample_rate / 1000).toFixed(1)} kHz`
        : `${(f().sample_rate / 1000).toFixed(1)} kHz`,
      f().channels === 1 ? "mono" : f().channels === 2 ? "stereo" : `${f().channels} channels`,
      fmtDuration(f().duration_secs),
      f().size_bytes ? fmtSize(f().size_bytes) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const detail = (index: number, fallback: string) => {
    if (index !== current()) return index < current() ? "done" : fallback;
    const step = props.step;
    if (step.stage === "views") return step.total ? `${step.done} / ${step.total}` : "none saved";
    const read = readRate(step, stepSecs());
    if (read && read.total)
      return [
        `${read.done ? fmtSize(read.done) : "0 MB"} of ${fmtSize(read.total)}`,
        read.perSecond ? `${fmtSize(read.perSecond)}/s` : null,
        read.remaining != null ? `~${Math.ceil(read.remaining)} s left` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    if (step.stage !== "decoding") return fallback;

    const decoded = (decodedShare(step) ?? 0) * f().duration_secs;
    const r = rate();
    return [
      `${fmtDuration(decoded)} of ${fmtDuration(f().duration_secs)}`,
      r ? `×${r.speed.toFixed(r.speed < 10 ? 1 : 0)} real time` : null,
      r ? `~${Math.ceil(r.remaining)} s left` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  return (
    <div class="opening-status" role="status" aria-live="polite">
      <div class="opening-status-head">
        <span class="spinner" aria-hidden="true" />
        <strong>Opening the track</strong>
        <span class="muted">{elapsed().toFixed(1)} s</span>
      </div>
      <p class="opening-status-facts">{facts()}</p>
      <ol class="stage-list">
        <For each={OPEN_STEPS}>
          {(step, index) => (
            <li
              data-state={
                index() < current() ? "done" : index() === current() ? "active" : "waiting"
              }
            >
              <span>{step.label}</span>
              <span class="muted">
                {detail(index(), step.stage === "decoding" ? decoderNote(props.fast) : step.detail)}
              </span>
            </li>
          )}
        </For>
      </ol>
      <Show when={share() != null}>
        <div
          class="opening-status-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor((share() ?? 0) * 100)}
        >
          <span style={{ width: `${(share() ?? 0) * 100}%` }} />
        </div>
      </Show>
    </div>
  );
}

const decoderNote = (fast: boolean) =>
  fast ? "the Fast spectrogram is drawn in the same pass" : "kept in memory for the plots";
