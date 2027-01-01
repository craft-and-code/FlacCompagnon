import { PlaybackOutputControls } from "../src/components/PlaybackOutputControls";
import { ConvertSettingsFields } from "../src/components/ConvertSettingsFields";
import type { PlaybackDevice, PlaybackOutputSettings, ConvertFormat } from "../src/types";
import { createComponent, createSignal, lazy, mergeProps } from "solid-js";
import { render } from "solid-js/web";
import { App } from "../src/App";
import { DeferredPanel } from "../src/components/DeferredPanel";
import { ResultsTable, type ResultsTableProps } from "../src/components/ResultsTable";
import { fixtureFiles } from "./analysis-fixtures";
export { fixtureFiles };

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
