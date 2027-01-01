import { Show } from "solid-js";
import { StreamPlot } from "../inspection/SpectrumCanvas";
import * as api from "../api";
import { commonDir } from "../format";
import { TrackPreview } from "../inspection/TrackPreview";
import type { createAppState } from "./createAppState";
import { dragFilesOut } from "./dragOut";
import { Footer } from "./Footer";
import { resultFilterKey } from "./resultFilters";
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
        onShowTags={inspection.canReopenTags() ? inspection.openTags : undefined}
      />
      <Show when={app.analysis.spectrogramPreview()} fallback={!tagsOnly() && <TrackPreview inspection={inspection} />}>
        {(stream) => {
          const label = () => {
            const file = stream().file();
            if (!file) return "Rendering spectrograms…";
            return file.unavailable ? `Charts unavailable · ${file.file}` : file.file;
          };
          return (
            <section class="track-preview batch-preview" aria-label="Rendering spectrograms">
              <StreamPlot compact preview={stream().growing()} label={label()} />
            </section>
          );
        }}
      </Show>
      <ResultsTable
        scrollRef={app.resultsTableRef}
        onRenderedPaths={app.setRenderedPaths}
        indexingTags={app.cache.indexing() && !!app.searchQuery().trim()}
        filterKey={resultFilterKey(app.searchQuery(), app.resultFilters)}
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
        onSelectRow={inspection.select}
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
