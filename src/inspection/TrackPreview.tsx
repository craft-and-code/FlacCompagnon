import { Button } from "@phemios/ui";
import { Maximize2 } from "lucide-solid";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { fmtDuration } from "../format";
import type { useTrackInspection } from "../components/useTrackInspection";
import { usePlotWidth } from "./usePlotWidth";
import { AnalysisMetrics, Verdict } from "./AnalysisResults";
import type { Session } from "./AudioPanel";
import { initialView, type Snapshot, type Spectrum } from "./model";
import { openingLine } from "./openingSteps";
import type { GrowingPreview } from "./previewStream";
import { FAST_FFT, spectrogramSpeed } from "./spectrogramPrefs";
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
          return audio.error() || openingLine(audio.step());
        }
        return (
          <section
            class="track-preview"
            aria-label="Track analysis"
            aria-hidden={!!inspection.path()}
          >
            <Show when={!inspection.path()}>
              <Show
                when={!inspection.audio()?.started() && inspection.audio()}
                keyed
                fallback={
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
                      fallback={
                        <Show
                          when={!inspection.audio()?.error() && inspection.audio()?.growing()}
                          fallback={<span role="status">{status()}</span>}
                        >
                          {(growing) => (
                            <GrowingSpectrum preview={growing()} cutoff={file.cutoff_hz} />
                          )}
                        </Show>
                      }
                    >
                      {(session) => (
                        <SpectrumThumbnail
                          session={session}
                          cutoff={file.cutoff_hz}
                          preview={inspection.audio()?.growing}
                        />
                      )}
                    </Show>
                  </button>
                }
              >
                {(audio) => (
                  <div class="track-preview-plot track-preview-wait">
                    <Button tone="primary" disabled={inspection.disabled()} onClick={audio.start}>
                      Load spectrogram
                    </Button>
                    <span>
                      {spectrogramSpeed() === "fast" ? "Fast" : "Normal"} · loads on click · change
                      it in Full analysis
                    </span>
                  </div>
                )}
              </Show>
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

type Preview = () => GrowingPreview | undefined;

function SpectrumThumbnail(props: { session: Session; cutoff: number | null; preview?: Preview }) {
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

function LiveSpectrum(props: { session: Session; cutoff: number | null; preview?: Preview }) {
  const { source, driver } = props.session;
  const view = initialView(source.buffer, props.session.fft);
  const signal = driver.signal(
    () => view.options,
    () => view.span,
  );
  // Keep the finished Fast preview on screen while the view adopts it.
  const image = () => {
    const preview = props.session.fft ? props.preview?.() : undefined;
    const finished = preview && preview.done === preview.spectrum.columns;
    return signal.image() ?? (finished ? preview.spectrum : undefined);
  };
  return (
    <SpectrumCanvas
      image={image}
      view={view}
      rate={source.buffer.sampleRate}
      duration={source.buffer.duration}
      cutoff={props.cutoff}
      caption="Spectrogram"
      waiting={
        signal.failed() ? "Spectrum unavailable · Open for details" : "Computing spectrogram…"
      }
    />
  );
}

/** The Fast preview while Rust is still decoding: finished columns from the left. */
function GrowingSpectrum(props: { preview: GrowingPreview; cutoff: number | null }) {
  const view = () => initialView(props.preview, FAST_FFT);
  const percent = () =>
    Math.floor((100 * props.preview.done) / props.preview.spectrum.columns) + "%";
  return (
    <SpectrumCanvas
      image={() => props.preview.spectrum}
      redraw={() => props.preview.done}
      view={view()}
      rate={props.preview.sampleRate}
      duration={props.preview.duration}
      cutoff={props.cutoff}
      caption={"Computing spectrogram (Fast) · " + percent()}
    />
  );
}

function SpectrumCanvas(props: {
  image: () => Spectrum | undefined;
  redraw?: () => unknown;
  view: Snapshot;
  rate: number;
  duration: number;
  cutoff: number | null;
  caption: string;
  waiting?: string;
}) {
  let canvas!: HTMLCanvasElement;
  const width = usePlotWidth(() => canvas);
  createEffect(() => {
    props.redraw?.();
    const image = props.image();
    if (width() && image)
      drawSpectrum(canvasFrame(canvas), image, props.view, props.rate, props.cutoff);
  });
  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`Spectrogram from 0 Hz to ${hz(props.rate / 2)}, ${fmtDuration(props.duration)}`}
      />
      <Show when={props.image()} fallback={<span role="status">{props.waiting}</span>}>
        <span class="track-preview-caption">{props.caption}</span>
        <span class="track-preview-scale">
          {hz(props.rate / 2)} · {fmtDuration(props.duration)}
        </span>
      </Show>
    </>
  );
}
