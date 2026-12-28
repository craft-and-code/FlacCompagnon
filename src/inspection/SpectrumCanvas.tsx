import { createEffect, Show } from "solid-js";
import { FrequencyMarks } from "../oneFile/FrequencyMarks";
import { fmtDuration } from "../format";
import { hz } from "./geometry";
import { initialView, spectrumPercent, type Snapshot, type Spectrum } from "./model";
import { canvasFrame, spectrumPainter } from "./plot";
import type { GrowingPreview } from "./previewStream";
import { usePlotWidth } from "./usePlotWidth";
import { useViewPalette } from "./viewPalette";
import "./SpectrumCanvas.css";

/** Use the one-file viewer's axes for a live preview outside the interactive plot. */
export function StreamPlot(props: {
  preview?: GrowingPreview;
  cutoff?: number | null;
  label: string;
  guides?: boolean;
  compact?: boolean;
}) {
  return (
    <div class="stream-plot">
      <FrequencyMarks rate={props.preview?.sampleRate ?? 0} log={false} guides={!!props.guides} compact={props.compact}>
        <div class="track-preview-plot">
          <Show when={props.preview} fallback={<span role="status">{props.label}</span>}>
            {(preview) => <GrowingSpectrum preview={preview()} label={props.label} cutoff={props.cutoff} />}
          </Show>
        </div>
      </FrequencyMarks>
    </div>
  );
}

export function GrowingSpectrum(props: { preview: GrowingPreview; cutoff?: number | null; label?: string }) {
  return (
    <SpectrumCanvas
      image={() => props.preview.spectrum}
      done={props.preview.done}
      view={initialView(props.preview)}
      rate={props.preview.sampleRate}
      duration={props.preview.duration}
      cutoff={props.cutoff}
      caption={props.label ?? "Computing spectrogram"}
    />
  );
}

export function SpectrumCanvas(props: {
  image: () => Spectrum | undefined;
  done?: number;
  view: Snapshot;
  rate: number;
  duration: number;
  cutoff?: number | null;
  caption: string;
  waiting?: string;
}) {
  let canvas!: HTMLCanvasElement;
  const drawSpectrum = spectrumPainter();
  const width = usePlotWidth(() => canvas);
  const withPalette = useViewPalette();
  const progress = () => {
    const image = props.image();
    return image && props.done != null ? " · " + spectrumPercent(props.done, image.columns) : "";
  };
  createEffect(() => {
    const image = props.image();
    if (!width()) return;
    const frame = canvasFrame(canvas);
    if (image) drawSpectrum(frame, image, withPalette(props.view), props.rate, props.cutoff, props.done);
  });
  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Spectrogram from 0 Hz to ${hz(props.rate / 2)}, ${fmtDuration(props.duration)}`}
      />
      <Show when={props.image()} fallback={<span role="status">{props.waiting}</span>}>
        <span class="track-preview-caption">
          <span>{props.caption}</span>
          {progress()}
        </span>
        <span class="track-preview-scale">
          {hz(props.rate / 2)} · {fmtDuration(props.duration)}
        </span>
      </Show>
    </>
  );
}
