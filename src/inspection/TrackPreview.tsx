import { Button } from "@phemios/ui";
import { Maximize2, RefreshCw } from "lucide-solid";
import { createEffect, createMemo, createSignal, Match, Show, Switch } from "solid-js";
import { IconButton } from "../components/IconButton";
import { fmtDuration } from "../format";
import type { useTrackInspection } from "../components/useTrackInspection";
import { usePlotWidth } from "./usePlotWidth";
import { AnalysisMetrics } from "./AnalysisMetrics";
import { AnalysisOverview } from "./AnalysisResults";
import type { Session } from "./AudioPanel";
import { initialView, type Snapshot, type Spectrum } from "./model";
import { openingLine } from "./openingSteps";
import type { GrowingPreview } from "./previewStream";
import { FAST_FFT, spectrogramSpeed } from "./spectrogramPrefs";
import { hz } from "./geometry";
import { canvasFrame, drawSpectrum } from "./plot";
import { useViewPalette } from "./viewPalette";
import { SavedImage } from "./SavedView";
import { BadgedTrackTitle } from "./TrackBadges";
import type { Version } from "./versions";

import "./TrackPreview.css";

/** Keep the table's geometry stable while Rust prepares the current track. */
export function TrackPreview(props: { inspection: ReturnType<typeof useTrackInspection> }) {
  const inspection = props.inspection;
  function readPreview() {
    const file = inspection.preview();
    if (!file) return;
    const audio = inspection.audio();
    const session = audio?.session();
    return {
      file,
      waiting: audio && !audio.started() ? audio : undefined,
      saved:
        audio?.savedPreview() ??
        session?.versions.find((v) => !v.view || v.view.options.graph === "spectrum"),
      session,
      growing: audio?.error() ? undefined : audio?.growing(),
      inspectSignal: audio?.inspectSignal,
      rejectPreview: audio?.rejectPreview,
      status: () => {
        if (file.error) return "Signal unavailable";
        if (inspection.missing(file.path)) return "Audio file missing";
        if (!audio) return "Spectrogram unavailable";
        return audio.error() || openingLine(audio.step());
      },
    };
  }
  // The inspector can move to another track while the table keeps its selection.
  // Keep the last thumbnail mounted without starting a second decode behind it.
  const preview = createMemo<ReturnType<typeof readPreview>>((previous) =>
    inspection.path() ? previous : readPreview(),
  );
  return (
    <Show when={preview()?.file} keyed>
      {(file) => {
        const open = () => inspection.open(file.path);
        const [broken, setBroken] = createSignal<Version>();
        const [showComputed, setShowComputed] = createSignal(false);
        const saved = () => {
          const version = preview()?.saved;
          return showComputed() || version === broken() ? undefined : version;
        };
        let plot: HTMLButtonElement | undefined;
        return (
          <section class="track-preview" aria-label="Track analysis" inert={!!inspection.path()}>
            <Show
              when={preview()?.waiting}
              keyed
              fallback={
                <button
                  ref={plot}
                  class="track-preview-plot"
                  type="button"
                  disabled={inspection.disabled()}
                  onClick={open}
                  aria-label={"Inspect spectrogram for " + file.file_name}
                >
                  <Switch fallback={<span role="status">{preview()?.status()}</span>}>
                    <Match when={saved()} keyed>
                      {(saved) => (
                        <SavedSpectrum
                          version={saved}
                          onError={() => {
                            setBroken(saved);
                            preview()?.rejectPreview?.(saved);
                          }}
                        />
                      )}
                    </Match>
                    <Match when={preview()?.session} keyed>
                      {(session) => (
                        <LiveSpectrum
                          session={session}
                          cutoff={file.cutoff_hz}
                          preview={preview()?.growing}
                        />
                      )}
                    </Match>
                    <Match when={preview()?.growing}>
                      {(growing) => <GrowingSpectrum preview={growing()} cutoff={file.cutoff_hz} />}
                    </Match>
                  </Switch>
                </button>
              }
            >
              {(audio) => (
                <div class="track-preview-plot track-preview-wait">
                  <Button tone="primary" disabled={inspection.disabled()} onClick={audio.start}>
                    Load spectrogram
                  </Button>
                  <span>
                    {spectrogramSpeed() === "fast" ? "Fast" : "Normal"} · change in Spectrograms ›
                    Inspector Quality
                  </span>
                </div>
              )}
            </Show>
            <Show when={saved() && preview()?.inspectSignal} keyed>
              {(inspectSignal) => (
                <IconButton
                  class="track-preview-compute"
                  title="Compute spectrogram"
                  icon={<RefreshCw size={14} aria-hidden="true" />}
                  disabled={inspection.disabled()}
                  onClick={() => {
                    plot?.focus({ preventScroll: true });
                    setShowComputed(true);
                    inspectSignal();
                  }}
                />
              )}
            </Show>
            <div class="track-preview-data">
              <div class="track-preview-heading">
                <BadgedTrackTitle file={file} />
                <Button
                  icon={<Maximize2 />}
                  tone="primary"
                  disabled={inspection.disabled()}
                  onClick={open}
                >
                  Full analysis
                </Button>
              </div>
              <AnalysisOverview track={file} />
              <AnalysisMetrics track={file} compact />
            </div>
          </section>
        );
      }}
    </Show>
  );
}

function SavedSpectrum(props: { version: Version; onError: () => void }) {
  return (
    <>
      <SavedImage version={props.version} onError={props.onError} />
      <span class="track-preview-caption">Saved spectrogram</span>
    </>
  );
}

function LiveSpectrum(props: {
  session: Session;
  cutoff: number | null;
  preview?: GrowingPreview;
}) {
  const { source, driver } = props.session;
  const view = initialView(source.buffer, props.session.fft);
  const signal = driver.signal(
    () => view.options,
    () => view.span,
  );
  // Keep the finished Fast preview on screen while the view adopts it.
  const image = () => {
    const preview = props.session.fft ? props.preview : undefined;
    return signal.image() ?? (preview?.confirmed ? preview.spectrum : undefined);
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

export function SpectrumCanvas(props: {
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
  const withPalette = useViewPalette();
  createEffect(() => {
    props.redraw?.();
    const image = props.image();
    if (width() && image)
      drawSpectrum(canvasFrame(canvas), image, withPalette(props.view), props.rate, props.cutoff);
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
