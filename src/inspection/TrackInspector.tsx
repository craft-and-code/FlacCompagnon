import { Button, IconButton } from "@phemios/ui";
import { ChevronLeft, ChevronRight, ArrowLeft } from "lucide-solid";
import { createEffect, createMemo, createSignal, For, Show, onMount, onCleanup } from "solid-js";
import type { createAppState } from "../components/createAppState";
import { Modal } from "../components/Modal";
import { ALL_COLUMNS, type ColumnKey } from "../components/resultColumns";
import type { FileAnalysis } from "../types";
import { fmtDuration } from "../format";
import type { Finding } from "./evidence";
import { AnalysisResults } from "./AnalysisResults";
import { ReportDetails } from "./ReportDetails";
import { AudioPanel } from "./AudioPanel";
import type { FindingRequest } from "./Inspector";
import { OpeningStatus } from "./OpeningStatus";
import type { useInspection } from "./useInspection";
import { SavedView } from "./SavedView";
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
  let back!: HTMLButtonElement;
  onMount(() => {
    const origin = document.activeElement;
    back?.focus();
    onCleanup(() => {
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    });
  });
  createEffect(() => {
    if (index() < 0 || props.app.appBusy()) props.close();
  });
  function step(delta: number) {
    const file = files()[index() + delta];
    if (file) props.choose(file.path);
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
      <Show when={track()} keyed>
        {(file) => (
          <TrackBody
            app={props.app}
            audio={props.audio}
            initialFinding={props.initialFinding}
            track={file}
            advanced={advanced()}
            showAdvanced={() => setAdvanced(true)}
          />
        )}
      </Show>
    </Modal>
  );
}

function TrackBody(props: Context & {
  track: FileAnalysis;
  advanced: boolean;
  showAdvanced: () => void;
}) {
  const file = props.track;
  const [findingRequest, setFindingRequest] = createSignal<FindingRequest | undefined>(
    props.initialFinding ? { finding: props.initialFinding } : undefined,
  );

  function showFinding(finding: Finding) {
    setFindingRequest({
      finding,
      reveal: (element) => {
        element.focus({ preventScroll: true });
        element.scrollIntoView?.({ block: "start" });
        setFindingRequest(undefined);
      },
    });
    props.showAdvanced();
  }

  return (
    <div class="track-body">
      <div class="inspect-line">
        <h2>{file.file_name}</h2>
        <small>
          {file.format} · {fmtDuration(file.duration_secs)}
        </small>
      </div>
      <AnalysisResults
        track={file}
        tags={props.app.cache.tags.get(file.path)}
        onFinding={props.audio && !props.audio.error() ? showFinding : undefined}
      >
        <Show when={!file.error}>
          <p>{file.detections?.detail}</p>
          <div class="track-groups">
            <For each={groups}>
              {(group) => (
                <table>
                  <caption>{group.title}</caption>
                  <tbody>
                    <For each={group.columns}>
                      {(column) => (
                        <tr>
                          <th scope="row">{column.label}</th>
                          {column.render(file, null, props.app.albumLevels().get(file.path))}
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              )}
            </For>
          </div>
        </Show>
        <ReportDetails track={file} />
      </AnalysisResults>
      <Show when={props.advanced && !file.error}>
        <Show
          when={!props.app.presence.missing.has(file.path)}
          fallback={
            <p role="status">
              Audio file missing. Relocate the file from the table to inspect its signal.
            </p>
          }
        >
          <Show when={props.audio} keyed>
            {(audio) => <NativePanel audio={audio} track={file} findingRequest={findingRequest()} />}
          </Show>
        </Show>
      </Show>
    </div>
  );
}

function NativePanel(props: { track: FileAnalysis; audio: ReturnType<typeof useInspection>; findingRequest?: FindingRequest }) {
  const { session, error, savedPreview, inspectSignal } = props.audio;
  createEffect(() => {
    if (props.findingRequest) inspectSignal();
  });
  return (
    <>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show
        when={session()}
        keyed
        fallback={
          <Show
            when={savedPreview()}
            keyed
            fallback={
              <Show when={!error()}>
                <OpeningStatus
                  step={props.audio.step()}
                  since={props.audio.since()}
                  track={props.track}
                  fast={props.audio.fast()}
                />
              </Show>
            }
          >
            {(version) => <SavedView version={version} inspect={inspectSignal} onError={inspectSignal} />}
          </Show>
        }
      >
        {(value) => <AudioPanel session={value} track={props.track} findingRequest={props.findingRequest} />}
      </Show>
    </>
  );
}

// Reuse the table's exact formatting and analysis availability checks, including hidden columns.
function group(title: string, keys: ColumnKey[]) {
  return { title, columns: ALL_COLUMNS.filter((c) => keys.includes(c.key)) };
}
const groups = [
  group("Source & integrity", [
    "format",
    "quality",
    "codec",
    "rate",
    "bits",
    "realBits",
    "bitrate",
    "length",
    "modified",
    "size",
    "detections",
    "cutoff",
    "fileMd5",
    "fileCrc32",
    "md5",
  ]),
  group("Levels & dynamics", [
    "clipping",
    "truePeak",
    "dynamics",
    "loudness",
    "albumLoudness",
    "momentary",
    "shortTerm",
    "lra",
  ]),
  group("Channels & defects", [
    "channels",
    "stereo",
    "balance",
    "hfStereo",
    "dcOffset",
    "localPhase",
    "bandPhase",
    "clicks",
    "dropouts",
  ]),
];
