import * as api from "../api";
import { commonDir } from "../format";
import { TrackPreview } from "../inspection/TrackPreview";
import type { createAppState } from "./createAppState";
import { dragFilesOut } from "./dragOut";
import { Footer } from "./Footer";
import { ResultsSummary } from "./ResultsSummary";
import { ResultsTable } from "./ResultsTable";
import type { useTrackInspection } from "./useTrackInspection";

export function WorkspaceListing(props: {
  app: ReturnType<typeof createAppState>;
  inspection: ReturnType<typeof useTrackInspection>;
}) {
  const app = props.app;
  const inspection = props.inspection;
  const tagsOnly = app.analysis.tagsOnly;
  const shownFilters = () =>
    tagsOnly()
      ? app.resultFilters.filter((filter) => filter.label === "Missing files")
      : app.resultFilters;
  return (
    <section class="results">
      <ResultsSummary
        report={app.analysis.report!}
        rootPath={commonDir(app.analysis.orderedFiles.map((f) => f.path))}
        selectedCount={app.selection.selectedPaths.length}
        visibleCount={app.visiblePaths()?.size ?? null}
        filters={shownFilters()}
        tagsOnly={tagsOnly()}
        filterControls={app.resultFilter}
        onToast={app.toastState.showToast}
        onShowTags={
          (tagsOnly()
            ? inspection.canShowBatchTags() && !inspection.batchTagsOpen()
            : inspection.tagsHidden())
            ? inspection.openTags
            : undefined
        }
      />
      {!tagsOnly() && <TrackPreview inspection={inspection} />}
      <ResultsTable
        scrollRef={app.resultsTableRef}
        onRenderedPaths={app.setRenderedPaths}
        indexingTags={app.cache.indexing() && !!app.searchQuery().trim()}
        filterKey={`${app.resultFilters.map((filter) => filter.active()).join(",")}:${app.searchQuery()}`}
        filterControls={app.resultFilter}
        tagColumns={tagsOnly() ? app.tagColumns() : undefined}
        tagEditor={tagsOnly() ? app.tagTable : undefined}
        dragOver={tagsOnly() ? app.drop.overTags : app.drop.overList}
        files={app.filesInTableOrder()}
        covers={app.cache.covers}
        tags={app.cache.tags}
        nowPlaying={app.playback.nowPlaying}
        selectedPaths={app.selection.selectedPaths}
        displayedFiles={app.displayedFiles()}
        albumLevels={app.albumLevels()}
        sort={app.sort()}
        onSortChange={app.onSortChange}
        onManualOrder={app.manualOrder}
        editingPath={app.editingPath()}
        renameBusy={app.appBusy()}
        trackActionsDisabled={app.appBusy()}
        missing={app.presence.missing}
        onSelectRow={tagsOnly() ? app.guardedSelectRow : inspection.select}
        onInspect={tagsOnly() ? undefined : inspection.open}
        onGeneratePdf={tagsOnly() ? undefined : app.generatePdf}
        onCompareSelectedFiles={
          !tagsOnly() && app.visibleSelectedPaths().length === 2
            ? app.menuActions().compareSelectedFiles
            : undefined
        }
        onStartRename={app.guardedStartRename}
        onCancelRename={app.cancelRename}
        onSubmitRename={app.submitRename}
        onReorder={app.reorderFiles}
        onDragOut={(paths) =>
          dragFilesOut(paths).catch((e) => app.toastState.showToast(String(e), "error"))
        }
        onReveal={(p) =>
          api.revealInFolder(p).catch((e) => app.toastState.showToast(String(e), "error"))
        }
        onRevealPaths={app.revealPaths}
        onCopyPaths={app.copyPaths}
        onTogglePlay={app.playback.togglePlay}
        onDelete={app.deleteRow}
      />
      <Footer
        files={app.analysis.orderedFiles}
        tagsOnly={tagsOnly()}
        selectedPaths={app.selection.selectedPaths}
        tags={app.cache.tags}
        nowPlaying={app.playback.nowPlaying}
        paused={app.playback.paused}
        position={app.playback.position}
        volume={app.playback.volume}
        muted={app.playback.muted}
        canGoPrevious={app.playbackQueue.canGoPrevious}
        canGoNext={app.playbackQueue.canGoNext}
        nextPlaybackPath={app.appBusy() ? undefined : app.playbackQueue.nextPath}
        canStart={app.playbackQueue.canStart}
        output={app.playbackOutput}
        onPrevious={app.playbackQueue.onPrevious}
        onTogglePause={app.playbackQueue.onPlayPause}
        onNext={app.playbackQueue.onNext}
        onSeek={app.playback.seek}
        onToggleMute={app.playback.toggleMute}
        onVolumeChange={app.playback.setVolume}
      />
    </section>
  );
}
