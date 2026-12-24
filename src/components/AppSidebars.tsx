import { createMemo, lazy } from "solid-js";
import type { TagSet } from "../types";
import type { createAppState } from "./createAppState";
import { DeferredPanel } from "./DeferredPanel";
import { PanelResizeHandle } from "./PanelResizeHandle";
import { usePanelWidth } from "./usePanelWidth";
import { MAX_SELECTED_ARTWORK } from "./useTagCache";
import { useTagPanelMode } from "./useTagPanelMode";

const TagPanel = lazy(() => import("./TagPanel").then((m) => ({ default: m.TagPanel })));
const ConvertPanel = lazy(() =>
  import("./ConvertPanel").then((m) => ({ default: m.ConvertPanel })),
);

type AppState = ReturnType<typeof createAppState>;

export function TagSidebar(props: { app: AppState; onClose: () => void }) {
  const tagsWidth = usePanelWidth("tagPanelWidth");
  const tagsOnly = props.app.analysis.tagsOnly;
  const selection = () => props.app.selection.selectedPaths;
  const bulkMode = useTagPanelMode();
  if (tagsOnly()) bulkMode.choose("edit");
  const tagSets = createMemo(() => tagsOnly()
    ? selection().map(props.app.tagTable.stagedTags).filter((tag): tag is TagSet => tag != null)
    : props.app.selectedTagSets(),
  );
  const canStage = () => props.app.tagTable.canEdit(selection());
  return (
    <DeferredPanel>
      <TagPanel
        width={tagsWidth.width()}
        handleRef={props.app.tagPanelRef}
        tagMode={tagsOnly() ? bulkMode : props.app.tagMode}
        selectedPaths={selection()}
        tagSets={tagSets()}
        formats={props.app.selectedFormats()}
        coverDragOver={props.app.drop.overCover}
        discogsCredential={props.app.discogsCredential}
        savingBlocked={props.app.appBusy() || (tagsOnly() && !canStage())}
        readingTags={props.app.cache.indexing() && props.app.selection.selectedPaths.length > 1}
        limitedArtwork={
          props.app.cache.large() && props.app.selection.selectedPaths.length > MAX_SELECTED_ARTWORK
        }
        onClose={props.onClose}
        onSaved={props.app.cache.invalidate}
        onStage={tagsOnly() ? props.app.tagTable.stageBatch : undefined}
        onToast={props.app.toastState.showToast}
      />
      <PanelResizeHandle
        side="left"
        panelId="tag-sidebar"
        label="Resize the tag panel"
        onResize={tagsWidth.choose}
      />
    </DeferredPanel>
  );
}

export function ConvertSidebar(props: { app: AppState }) {
  const convertWidth = usePanelWidth("convertPanelWidth");
  return (
    <DeferredPanel>
      <PanelResizeHandle
        side="right"
        panelId="convert-sidebar"
        label="Resize the conversion panel"
        disabled={props.app.convert.busy}
        onResize={convertWidth.choose}
      />
      <ConvertPanel
        width={convertWidth.width()}
        targets={props.app.convert.targets}
        selected={props.app.convert.selected}
        format={props.app.convert.format}
        bitrateKbps={props.app.convert.bitrateKbps}
        flacEffort={props.app.convert.flacEffort}
        preserveModtime={props.app.convert.preserveModtime}
        copyOthers={props.app.convert.copyOthers}
        importing={props.app.convert.importing}
        busy={props.app.convert.busy}
        canConvert={props.app.convert.canConvert}
        cancelling={props.app.convert.cancelling}
        progressLabel={props.app.convert.progressLabel}
        issues={props.app.convert.issues}
        dragOver={props.app.drop.overConvert}
        mainSelectionCount={props.app.selection.selectedPaths.length}
        onClose={props.app.convert.closePanel}
        onSetFormat={props.app.convert.setFormat}
        onSetBitrateKbps={props.app.convert.setBitrateKbps}
        onSetFlacEffort={props.app.convert.setFlacEffort}
        onSetPreserveModtime={props.app.convert.setPreserveModtime}
        onSetCopyOthers={props.app.convert.setCopyOthers}
        onRemoveTarget={props.app.convert.removeTarget}
        onClearTargets={props.app.convert.clearTargets}
        onToggleSelected={props.app.convert.toggleSelected}
        onAddSelected={() => void props.app.convert.addTargets(props.app.selection.selectedPaths)}
        onConvert={() => void props.app.convert.convert()}
        onCancel={() => void props.app.convert.cancel()}
      />
    </DeferredPanel>
  );
}
