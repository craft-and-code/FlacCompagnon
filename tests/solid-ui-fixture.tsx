import { PlaybackOutputControls } from "../src/components/PlaybackOutputControls";
import { ConvertSettingsFields } from "../src/components/ConvertSettingsFields";
import type { PlaybackDevice, PlaybackOutputSettings, ConvertFormat } from "../src/types";
import { createComponent, createSignal, lazy, mergeProps } from "solid-js";
import { render } from "solid-js/web";
import { App } from "../src/App";
import { DeferredPanel } from "../src/components/DeferredPanel";
import { ResultsTable, type ResultsTableProps } from "../src/components/ResultsTable";
import type { FileAnalysis } from "../src/types";

export function fixtureFiles(count: number): FileAnalysis[] {
  return Array.from({ length: count }, (_, index) => ({
    path: `/fixture/track-${index}.flac`,
    file_name: `Track ${index}.flac`,
    format: "FLAC",
    codec: null,
    ext_mismatch: false,
    sample_rate: 44100,
    channels: 2,
    declared_bits: 16,
    duration_secs: 180,
    size_bytes: 20000000,
    bitrate_kbps: 889,
    modified_unix: null,
    detections: {
      upscaling: false,
      upsampling: false,
      transcoding: false,
      detail: "",
      summary: "Clean",
    },
    cutoff_hz: 20000,
    cutoff_ratio: 0.9,
    real_bit_depth: 16,
    lattice_score: null,
    fake_stereo: false,
    badge: null,
    clipping: {
      clipped: false,
      clipped_samples: 0,
      clip_events: 0,
      peak: 0.9,
      peak_dbfs: -1,
      true_peak: 0.9,
      true_peak_dbtp: -1,
    },
    dr_db: 12,
    rms_dbfs: -16.25,
    crest_factor_db: 15.25,
    signal_revision: 1,
    flac_md5: { state: "Match" },
    file_md5: null,
    file_crc32: null,
    error: null,
  }));
}
export function mountApp(element: HTMLElement) {
  return render(() => <App />, element);
}
export function mountDeferredPanel(element: HTMLElement) {
  const Panel = lazy(async () => ({ default: () => <p>Ready</p> }));
  return render(
    () => (
      <DeferredPanel>
        <Panel />
      </DeferredPanel>
    ),
    element,
  );
}
export function mountTable(element: HTMLElement, files = fixtureFiles(10000)) {
  let update!: (patch: Partial<ResultsTableProps>) => void;
  const scrollRef = { current: null };
  const initial: ResultsTableProps = {
    files,
    displayedFiles: files,
    filterKey: "",
    covers: new Map(),
    tags: new Map(),
    nowPlaying: null,
    selectedPaths: [],
    sort: null,
    editingPath: null,
    renameBusy: false,
    trackActionsDisabled: false,
    missing: new Set(),
    scrollRef,
    onSelectRow: (path) => update({ selectedPaths: [path] }),
    onInspect() {},
    onStartRename: (path) => update({ editingPath: path }),
    onCancelRename: () => update({ editingPath: null }),
    onSubmitRename() {},
    onSortChange() {},
    onReorder() {},
    onReveal() {},
    onTogglePlay() {},
    onDelete() {},
  };
  const dispose = render(() => {
    const [state, setState] = createSignal(initial);
    update = (patch) => setState((previous) => ({ ...previous, ...patch }));
    return createComponent(ResultsTable, mergeProps(state));
  }, element);
  return { update, dispose, scrollRef, files };
}

export { createRoot, createSignal } from "solid-js";
export { useExports } from "../src/components/useExports";
export { paletteGradient } from "../src/inspection/plot";
export { initialView } from "../src/inspection/model";
export { embed } from "../src/inspection/versions";

export function mountOutput(element: HTMLElement) {
  let update!: (devices: PlaybackDevice[]) => void;
  const dispose = render(() => {
    const [devices, setDevices] = createSignal<PlaybackDevice[]>([]);
    const [settings, setSettings] = createSignal<PlaybackOutputSettings>({
      mode: "dop",
      device_id: "saved-dac",
      dop_compatible: true,
    });
    update = setDevices;
    return (
      <PlaybackOutputControls
        settings={settings()}
        devices={devices()}
        loading={false}
        opening={false}
        paused={false}
        transport={null}
        onChange={setSettings}
        onRefresh={() => {}}
      />
    );
  }, element);
  return { update, dispose };
}
export function mountConversionSettings(element: HTMLElement) {
  let update!: (format: ConvertFormat) => void;
  const dispose = render(() => {
    const [format, setFormat] = createSignal<ConvertFormat>("opus");
    update = setFormat;
    return (
      <ConvertSettingsFields
        format={format()}
        bitrateKbps={192}
        flacEffort="balanced"
        preserveModtime={false}
        copyOthers={false}
        busy={false}
        onSetFormat={setFormat}
        onSetBitrateKbps={() => {}}
        onSetFlacEffort={() => {}}
        onSetCopyOthers={() => {}}
        onSetPreserveModtime={() => {}}
      />
    );
  }, element);
  return { update, dispose };
}
