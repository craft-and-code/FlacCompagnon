import { Button, IconButton } from "@phemios/ui";
import { ChevronLeft, ChevronRight, ArrowLeft } from "lucide-solid";
import { createEffect, createMemo, createSignal, Show, onMount, onCleanup } from "solid-js";
import type { createAppState } from "../components/createAppState";
import { Modal } from "../components/Modal";
import type { FileAnalysis } from "../types";
import { fmtTrackDuration } from "../format";
import type { Finding } from "./evidence";
import { AnalysisResults } from "./AnalysisResults";
import { ReportDetails } from "./ReportDetails";
import { TrackReportTables } from "./TrackReportTables";
import { AudioPanel } from "./AudioPanel";
import type { FindingRequest } from "./Inspector";
import { StreamPlot } from "./SpectrumCanvas";
import { useSpectrogramGuides } from "./spectrogramPrefs";
import { OpeningStatus } from "./OpeningStatus";
import type { useInspection } from "./useInspection";
import { SavedTrackImages } from "./SavedTrackImages";
import { BadgedTrackTitle } from "./TrackBadges";
import { audioEncoding } from "./qualityEvidence";
import "./inspection.css";
import "./TrackInspector.css";

type Context = {
  app: ReturnType<typeof createAppState>;
  audio?: ReturnType<typeof useInspection>;
  initialFinding?: Finding;
};

export default function TrackInspector(
  props: Context & {
    path: string;
    choose: (path: string) => void;
    close: () => void;
  },
) {
  const files = () => props.app.displayedFiles();
  const index = createMemo(() => files().findIndex((f) => f.path === props.path));
  const track = () => files()[index()];
  const [advanced, setAdvanced] = createSignal(true);
  const [reportOpen, setReportOpen] = createSignal(false);
  const [measurementsOpen, setMeasurementsOpen] = createSignal(false);
  const findingRequest = createMemo(() => {
    const finding = props.initialFinding;
    return finding ? { finding } : undefined;
  });
  let back!: HTMLButtonElement;
  let body!: HTMLDivElement;
  onMount(() => {
    const origin = document.activeElement;
    back?.focus();
    onCleanup(() => {
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    });
  });
  createEffect(() => {
    if (index() < 0 || (props.app.appBusy() && !props.app.analysis.measuringAlbum)) props.close();
  });
  function step(delta: number) {
    const file = files()[index() + delta];
    if (file) {
      body.scrollTop = 0;
      setReportOpen(false);
      setMeasurementsOpen(false);
      props.choose(file.path);
    }
  }
  return (
    <Modal
      open={!!track()}
      innerClassName="modal-card inspection track-inspector"
      onClose={props.close}
    >
      <div class="inspect-line">
        <div class="inspect-actions">
          <Button ref={back} icon={<ArrowLeft />} onClick={props.close}>
            Back to table
          </Button>
          <IconButton
            label="Inspect previous track"
            disabled={index() <= 0}
            icon={<ChevronLeft size={18} />}
            onClick={() => step(-1)}
          />
          <span>
            {index() + 1} / {files().length}
          </span>
          <IconButton
            label="Inspect next track"
            disabled={index() >= files().length - 1}
            icon={<ChevronRight size={18} />}
            onClick={() => step(1)}
          />
        </div>
        <div class="inspect-actions">
          <Button aria-pressed={!advanced()} onClick={() => setAdvanced(false)}>
            Simple
          </Button>
          <Button aria-pressed={advanced()} onClick={() => setAdvanced(true)}>
            Advanced
          </Button>
        </div>
      </div>
      <div class="track-body" ref={body}>
        <Show when={track()} keyed>
          {(file) => (
            <TrackBody
              app={props.app}
              audio={props.audio}
              track={file}
              advanced={advanced()}
              reportOpen={reportOpen()}
              onReportToggle={setReportOpen}
              measurementsOpen={measurementsOpen()}
              onMeasurementsToggle={setMeasurementsOpen}
            />
          )}
        </Show>
        <Show when={advanced() && track()}>
          {(file) => (
            <Show when={!file().error}>
              <Show
                when={!props.app.presence.missing.has(file().path)}
                fallback={
                  <p role="status">
                    Audio file missing. Relocate the file from the table to inspect its signal.
                  </p>
                }
              >
                <Show when={props.audio} keyed>
                  {(audio) => <NativePanel audio={audio} track={file()} findingRequest={findingRequest()} />}
                </Show>
              </Show>
            </Show>
          )}
        </Show>
      </div>
    </Modal>
  );
}

function TrackBody(props: Pick<Context, "app" | "audio"> & {
  track: FileAnalysis;
  advanced: boolean;
  reportOpen: boolean;
  onReportToggle: (open: boolean) => void;
  measurementsOpen: boolean;
  onMeasurementsToggle: (open: boolean) => void;
}) {
  const file = props.track;
  const album = () => props.app.albumLevels().get(file.path);
  const encoding = audioEncoding(file);
  const compression = encoding && { lossless: "Lossless", lossy: "Lossy", pcm: "Uncompressed PCM" }[encoding];
  const duration = fmtTrackDuration(file.duration_secs);
  const details = [file.format && `Container: ${file.format}`, compression, duration].filter(Boolean).join(" · ");
  const measureAlbum = () => {
    if (!props.app.appBusy() && !props.app.presence.missing.has(file.path)) {
      void props.app.analysis.measureAlbumLoudness([file.path]);
    }
  };

  return (
    <>
      <div class="inspect-line">
        <BadgedTrackTitle file={file} />
        <Show when={details}><small>{details}</small></Show>
      </div>
      <AnalysisResults
        track={file}
        tags={props.app.cache.tags.get(file.path)}
        reportOpen={props.reportOpen}
        onReportToggle={props.onReportToggle}
      >
        <Show when={!file.error}>
          <TrackReportTables track={file} album={album()} onToast={props.app.toastState.showToast} />
        </Show>
        <ReportDetails
          track={file}
          albumLufs={album()?.lufs ?? null}
          measurementsOpen={props.measurementsOpen}
          onMeasurementsToggle={props.onMeasurementsToggle}
          onMeasureAlbum={!file.error && !props.app.presence.missing.has(file.path) ? measureAlbum : undefined}
          albumTask={props.app.analysis.measuringAlbum ? {
            cancel: props.app.analysis.cancelTask,
            cancelling: props.app.analysis.cancelling,
          } : undefined}
        />
      </AnalysisResults>
      <Show when={props.advanced && !props.app.presence.missing.has(file.path)}>
        <SavedTrackImages track={file} revision={props.audio?.savedRevision() ?? 0} />
      </Show>
    </>
  );
}

function NativePanel(props: { track: FileAnalysis; audio: ReturnType<typeof useInspection>; findingRequest?: FindingRequest }) {
  const { inspectorSession, error } = props.audio;
  const [guides] = useSpectrogramGuides("inspector");
  return (
    <>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show
        when={inspectorSession()}
        keyed
        fallback={
          <Show when={!error()}>
            <div class="track-opening">
              <Show
                when={props.audio.growing()}
                fallback={
                  <OpeningStatus
                    step={props.audio.step()}
                    since={props.audio.since()}
                    stageSince={props.audio.stageSince()}
                    track={props.track}
                    fast={props.audio.fast()}
                  />
                }
              >
                {(preview) => (
                  <StreamPlot
                    preview={preview()}
                    label={props.audio.fast() ? "Computing (Fast)" : "Computing (Normal)"}
                    cutoff={props.track.cutoff_hz}
                    guides={guides()}
                  />
                )}
              </Show>
            </div>
          </Show>
        }
      >
        {(value) => <AudioPanel session={value} track={props.track} findingRequest={props.findingRequest} />}
      </Show>
    </>
  );
}
