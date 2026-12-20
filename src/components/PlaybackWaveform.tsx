import { createMemo } from "solid-js";
import type { PlaybackWaveform as Envelope } from "../types";
import "./PlaybackWaveform.css";

/** Source-clock geometry adapted from Phémios's waveform timeline. */
export function PlaybackWaveform(props: { envelope: Envelope; progress: number }) {
  const path = createMemo(() => {
    const { peaks, bucket_frames, sample_rate, duration_ms } = props.envelope;
    const scale = (bucket_frames * 1_000_000) / (sample_rate * duration_ms);
    return peaks
      .map((peak, index) => {
        const x = Math.min(999, index * scale);
        const amplitude = Math.max(0.5, Math.min(1, peak) * 18);
        return `M${x.toFixed(2)} ${(20 - amplitude).toFixed(2)}V${(20 + amplitude).toFixed(2)}`;
      })
      .join("");
  });
  return (
    <div class="playback-waveform" aria-hidden="true">
      <svg viewBox="0 0 1000 40" preserveAspectRatio="none">
        <line x1="0" x2="1000" y1="20" y2="20" class="playback-waveform-baseline" />
        <path d={path()} class="playback-waveform-envelope" />
      </svg>
      <svg
        viewBox="0 0 1000 40"
        preserveAspectRatio="none"
        style={{ "clip-path": `inset(0 ${100 - props.progress * 100}% 0 0)` }}
      >
        <path d={path()} class="playback-waveform-played" />
      </svg>
      <svg viewBox="0 0 1000 40" preserveAspectRatio="none">
        <line
          x1={props.progress * 1000}
          x2={props.progress * 1000}
          y1="2"
          y2="38"
          class="playback-waveform-cursor"
        />
      </svg>
    </div>
  );
}
