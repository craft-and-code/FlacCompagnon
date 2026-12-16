import { Button } from "@phemios/ui";
import { Maximize2 } from "lucide-solid";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { fmtDuration } from "../format";
import type { useTrackInspection } from "../components/useTrackInspection";
import { usePlotWidth } from "./usePlotWidth";
import { AnalysisMetrics, Verdict } from "./AnalysisResults";
import type { Session } from "./AudioPanel";
import { initialView } from "./model";
import { hz } from "./geometry";
import { canvasFrame, drawSpectrum } from "./plot";

import "./TrackPreview.css";

/** Keep the table's geometry stable while Rust prepares the current track. */
export function TrackPreview(props: { inspection: ReturnType<typeof useTrackInspection> }) {
  const inspection = props.inspection;
  return (
    <Show when={inspection.preview()} keyed>
      {(file) => {
        const open = () => inspection.open(file.path);
        function status() {
          if (file.error) return "Signal unavailable";
          if (inspection.missing(file.path)) return "Audio file missing";
          const audio = inspection.audio();
          if (!audio) return "Open the analysis to inspect the audio";
          return audio.error() || "Preparing spectrogram…";
        }
        return (
          <section
            class="track-preview"
            aria-label="Track analysis"
            aria-hidden={!!inspection.path()}
          >
            <Show when={!inspection.path()}>
              <button
                class="track-preview-plot"
                type="button"
                disabled={inspection.disabled()}
                onClick={open}
                aria-label={"Inspect spectrogram for " + file.file_name}
              >
                <Show
                  when={inspection.audio()?.session()}
                  keyed
                  fallback={<span role="status">{status()}</span>}
                >
                  {(session) => <SpectrumThumbnail session={session} cutoff={file.cutoff_hz} />}
                </Show>
              </button>
              <div class="track-preview-data">
                <div class="track-preview-heading">
                  <h2 title={file.file_name}>{file.file_name}</h2>
                  <Button
                    icon={<Maximize2 />}
                    tone="primary"
                    disabled={inspection.disabled()}
                    onClick={open}
                  >
                    Full analysis
                  </Button>
                </div>
                <Verdict track={file} />
                <AnalysisMetrics track={file} compact />
              </div>
            </Show>
          </section>
        );
      }}
    </Show>
  );
}

function SpectrumThumbnail(props: { session: Session; cutoff: number | null }) {
  const stored = props.session.versions.find((v) => !v.view || v.view.options.graph === "spectrum");
  const [broken, setBroken] = createSignal(false);
  if (stored) {
    const url = URL.createObjectURL(stored.image);
    onCleanup(() => URL.revokeObjectURL(url));
    return (
      <Show when={!broken()} fallback={<LiveSpectrum {...props} />}>
        <img src={url} alt={stored.name} onError={() => setBroken(true)} />
        <span class="track-preview-caption">Saved spectrogram</span>
      </Show>
    );
  }
  return <LiveSpectrum {...props} />;
}

function LiveSpectrum(props: { session: Session; cutoff: number | null }) {
  const { source, driver } = props.session;
  const { duration, sampleRate } = source.buffer;
  const view = initialView(source.buffer);
  const signal = driver.signal(
    () => view.options,
    () => view.span,
  );
  let canvas!: HTMLCanvasElement;
  const width = usePlotWidth(() => canvas);
  createEffect(() => {
    const image = signal.image();
    if (width() && image) drawSpectrum(canvasFrame(canvas), image, view, sampleRate, props.cutoff);
  });
  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Spectrogram from 0 Hz to ${hz(sampleRate / 2)}, ${fmtDuration(duration)}`}
      />
      <Show
        when={signal.image()}
        fallback={
          <span role="status">
            {signal.failed() ? "Spectrum unavailable · Open for details" : "Computing spectrogram…"}
          </span>
        }
      >
        <span class="track-preview-caption">Spectrogram</span>
        <span class="track-preview-scale">
          {hz(sampleRate / 2)} · {fmtDuration(duration)}
        </span>
      </Show>
    </>
  );
}
