import { Button } from "@phemios/ui";
import { Maximize2, RefreshCw } from "lucide-solid";
import { createMemo, createSignal, Match, Show, Switch } from "solid-js";
import { FrequencyMarks } from "../oneFile/FrequencyMarks";
import { IconButton } from "../components/IconButton";
import type { useTrackInspection } from "../components/useTrackInspection";
import { GrowingSpectrum, SpectrumCanvas } from "./SpectrumCanvas";
import { AnalysisMetrics } from "./AnalysisMetrics";
import { AnalysisOverview } from "./AnalysisResults";
import type { Session } from "./AudioPanel";
import { initialView } from "./model";
import { openingLine } from "./openingSteps";
import type { GrowingPreview } from "./previewStream";
import { spectrogramSpeed } from "./spectrogramPrefs";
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
      fast: audio?.fast(),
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
    <Show when={preview()?.file.path} keyed>
      {(path) => {
        const file = () => preview()!.file;
        const open = () => inspection.open(path);
        const [broken, setBroken] = createSignal<Version>();
        const [computedFor, setComputedFor] = createSignal<() => void>();
        const saved = () => {
          const current = preview();
          const version = current?.saved;
          const requestedLive = current?.inspectSignal && current.inspectSignal === computedFor();
          return requestedLive || version === broken() ? undefined : version;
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
                  aria-label={"Inspect spectrogram for " + file().file_name}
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
                        <FrequencyMarks rate={session.source.buffer.sampleRate} log={false} guides={false} compact>
                          <LiveSpectrum
                            session={session}
                            cutoff={file().cutoff_hz}
                            preview={preview()?.growing}
                          />
                        </FrequencyMarks>
                      )}
                    </Match>
                    <Match when={preview()?.growing}>
                      {(growing) => (
                        <FrequencyMarks rate={growing().sampleRate} log={false} guides={false} compact>
                          <GrowingSpectrum
                            preview={growing()}
                            label={preview()?.fast ? "Computing (Fast)" : "Computing (Normal)"}
                            cutoff={file().cutoff_hz}
                          />
                        </FrequencyMarks>
                      )}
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
                    setComputedFor(() => inspectSignal);
                    inspectSignal();
                  }}
                />
              )}
            </Show>
            <div class="track-preview-data">
              <div class="track-preview-heading">
                <BadgedTrackTitle file={file()} />
                <Button
                  icon={<Maximize2 />}
                  tone="primary"
                  disabled={inspection.disabled()}
                  onClick={open}
                >
                  Full analysis
                </Button>
              </div>
              <AnalysisOverview track={file()} />
              <AnalysisMetrics track={file()} compact />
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
  // Keep the accepted columns visible while the signal driver adopts them.
  const image = () => {
    return signal.image() ?? signal.growing?.()?.spectrum ?? (
      props.preview?.confirmed && !signal.failed() ? props.preview.spectrum : undefined
    );
  };
  return (
    <SpectrumCanvas
      image={image}
      done={signal.image() ? undefined : signal.growing?.()?.done}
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
