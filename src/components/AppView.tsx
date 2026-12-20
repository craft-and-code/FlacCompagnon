import { lazy, Show } from "solid-js";
// Application root: owns the state several features share, and wires the
// pieces together. Anything with real logic of its own lives in a hook or a
// component under src/components — this file should stay readable as a
// description of the app's shape.
import * as api from "../api";
import "../App.css";
import { commonDir } from "../format";
import { ConfirmDialog } from "./ConfirmDialog";
import type { createAppState } from "./createAppState";
import { DeferredPanel } from "./DeferredPanel";
import { Dropzone } from "./Dropzone";
import { Footer } from "./Footer";
import { AnalysisProgress } from "./AnalysisProgress";
import { DropGuard } from "./Progress";
import { ResultsSummary } from "./ResultsSummary";
import { ResultsTable } from "./ResultsTable";
import { MAX_SELECTED_ARTWORK } from "./useTagCache";
import { SpectrogramReport } from "./SpectrogramReport";
import { useTrackInspection } from "./useTrackInspection";
import { TrackPreview } from "../inspection/TrackPreview";
import { TopBar } from "./TopBar";
// These panels are absent from the initial screen; load their code and CSS
// only when needed, without delaying window reveal or native event listeners.
const TrackInspector = lazy(() => import("../inspection/TrackInspector"));
const TagPanel = lazy(() => import("./TagPanel").then((m) => ({ default: m.TagPanel })));
const ConvertPanel = lazy(() =>
  import("./ConvertPanel").then((m) => ({ default: m.ConvertPanel })),
);
const PlaylistFormatModal = lazy(() =>
  import("./PlaylistFormatModal").then((m) => ({ default: m.PlaylistFormatModal })),
);
/** Desktop layout reads the live session without owning backend state. */
export function AppView(props: { app: ReturnType<typeof createAppState> }) {
  const inspection = useTrackInspection(props.app);
  return (
    <div id="app">
      <TopBar
        busy={props.app.appBusy()}
        exportBusy={props.app.exports.exporting()}
        hasReport={props.app.hasResults()}
        selectionEnabled={props.app.canSelectResults()}
        searchQuery={props.app.searchQuery()}
        onSearchChange={props.app.setSearchQuery}
        selectedCount={props.app.selection.selectedPaths.length}
        onSelectAll={props.app.guardedSelectAll}
        onDeselectAll={props.app.guardedDeselectAll}
        onInvertSelection={props.app.guardedInvertSelection}
        renumberBusy={props.app.renumberTracks.busy}
        renumberCount={props.app.visibleSelectedPaths().length}
        onRenumberTracks={props.app.renumberTracks.open}
        onPick={() => void props.app.pickFolder()}
        onSave={() => void props.app.exports.saveReport()}
        onExportPlaylist={() => props.app.setPlaylistModalOpen(true)}
        onGenerateSpectrograms={() =>
          void props.app.analysis.generateSpectrograms(
            props.app.spectrogram.size,
            props.app.spectrogram.color,
          )
        }
        onReset={props.app.menuActions().reset}
        onOpenConvert={props.app.convert.togglePanel}
        onRefreshPresence={() => void props.app.presence.refresh()}
        checkingPresence={props.app.presence.checking}
        missingCount={props.app.presence.missing.size}
        onRelocateMissing={() => void props.app.relocateMissing()}
        canUpdateReport={props.app.analysis.reportPath != null}
        onUpdateReport={() => void props.app.exports.updateLoadedReport()}
      />

      <div class="main-row">
        {inspection.showTags() && (
          <DeferredPanel>
            <TagPanel
              handleRef={props.app.tagPanelRef}
              selectedPaths={props.app.selection.selectedPaths}
              tagSets={props.app.selectedTagSets()}
              formats={props.app.selectedFormats()}
              coverDragOver={props.app.drop.overCover}
              discogsCredential={props.app.discogsCredential}
              savingBlocked={props.app.appBusy()}
              readingTags={props.app.cache.indexing() && props.app.selection.selectedPaths.length > 1}
              limitedArtwork={props.app.cache.large() && props.app.selection.selectedPaths.length > MAX_SELECTED_ARTWORK}
              onClose={inspection.closeTags}
              onSaved={props.app.cache.invalidate}
              onToast={props.app.toastState.showToast}
            />
          </DeferredPanel>
        )}

        <div class="main-col">
          {props.app.analysis.importError && (
            <p class="analysis-import-error" role="alert">
              {props.app.analysis.importError}
            </p>
          )}
          {!props.app.hasResults() && !props.app.analysis.busy && (
            <Dropzone dragOver={props.app.drop.overList} />
          )}

          {props.app.hasResults() &&
            (!props.app.analysis.busy || props.app.analysis.keepResultsWhileBusy) &&
            props.app.analysis.report && (
              <section class="results">
                <ResultsSummary
                  report={props.app.analysis.report}
                  rootPath={commonDir(props.app.analysis.report.files.map((f) => f.path))}
                  selectedCount={props.app.selection.selectedPaths.length}
                  visibleCount={props.app.visiblePaths()?.size ?? null}
                  lossyFilter={props.app.detectionFilter.value()}
                  setLossyFilter={props.app.detectionFilter.set}
                  missing={props.app.presence.missing}
                  onToast={props.app.toastState.showToast}
                  onShowTags={inspection.tagsHidden() ? inspection.openTags : undefined}
                />
                <TrackPreview inspection={inspection} />
                <ResultsTable
                  scrollRef={props.app.resultsTableRef}
                  onRenderedPaths={props.app.setRenderedPaths}
                  indexingTags={props.app.cache.indexing() && !!props.app.searchQuery().trim()}
                  filterKey={`${props.app.detectionFilter.value()}: ${props.app.searchQuery()}`}
                  files={props.app.analysis.orderedFiles}
                  covers={props.app.cache.covers}
                  tags={props.app.cache.tags}
                  nowPlaying={props.app.playback.nowPlaying}
                  selectedPaths={props.app.selection.selectedPaths}
                  displayedFiles={props.app.displayedFiles()}
                  albumLevels={props.app.albumLevels()}
                  sort={props.app.sort()}
                  onSortChange={props.app.onSortChange}
                  editingPath={props.app.editingPath()}
                  renameBusy={props.app.appBusy()}
                  trackActionsDisabled={props.app.appBusy()}
                  missing={props.app.presence.missing}
                  onSelectRow={inspection.select}
                  onInspect={inspection.open}
                  onStartRename={props.app.guardedStartRename}
                  onCancelRename={props.app.cancelRename}
                  onSubmitRename={props.app.submitRename}
                  onReorder={props.app.analysis.setDisplayOrder}
                  onReveal={(p) =>
                    api
                      .revealInFolder(p)
                      .catch((e) => props.app.toastState.showToast(String(e), "error"))
                  }
                  onTogglePlay={props.app.playback.togglePlay}
                  onDelete={props.app.deleteRow}
                />
                <Footer
                  files={props.app.analysis.orderedFiles}
                  selectedPaths={props.app.selection.selectedPaths}
                  tags={props.app.cache.tags}
                  nowPlaying={props.app.playback.nowPlaying}
                  paused={props.app.playback.paused}
                  position={props.app.playback.position}
                  volume={props.app.playback.volume}
                  muted={props.app.playback.muted}
                  canGoPrevious={props.app.playbackQueue.canGoPrevious}
                  canGoNext={props.app.playbackQueue.canGoNext}
                  canStart={props.app.playbackQueue.canStart}
                  output={props.app.playbackOutput}
                  onPrevious={props.app.playbackQueue.onPrevious}
                  onTogglePause={props.app.playbackQueue.onPlayPause}
                  onNext={props.app.playbackQueue.onNext}
                  onSeek={props.app.playback.seek}
                  onToggleMute={props.app.playback.toggleMute}
                  onVolumeChange={props.app.playback.setVolume}
                />
              </section>
            )}

          {props.app.analysis.busy && (
            <AnalysisProgress
              analyzing={!props.app.analysis.keepResultsWhileBusy}
              label={props.app.analysis.progressLabel}
              percent={props.app.analysis.progressPercent}
              measuringAlbum={props.app.analysis.measuringAlbum}
              cancelDisabled={props.app.analysis.cancelling}
              onCancel={props.app.analysis.canCancel ? props.app.analysis.cancelTask : undefined}
              onToast={props.app.toastState.showToast}
            />
          )}
        </div>

        {props.app.convert.open && (
          <DeferredPanel>
            <ConvertPanel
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
              onAddSelected={() =>
                void props.app.convert.addTargets(props.app.selection.selectedPaths)
              }
              onConvert={() => void props.app.convert.convert()}
              onCancel={() => void props.app.convert.cancel()}
            />
          </DeferredPanel>
        )}
      </div>

      {/* Freezes the whole app while a conversion runs (an explicit request): one
          click-blocking overlay instead of a `disabled` prop everywhere. It sits
          below the conversion panel (z-index in App.css), whose Cancel still works. */}
      {props.app.convert.busy && <div class="app-freeze-overlay" />}

      {props.app.drop.blocked && (
        <DropGuard
          message={
            props.app.convert.busy
              ? "Conversion in progress — please wait before dropping files"
              : props.app.renameFileState.busy
                ? "Renaming a file — please wait before dropping files"
                : "Analysis in progress — please wait before dropping files"
          }
        />
      )}

      {props.app.playlistModalOpen() && (
        <DeferredPanel>
          <PlaylistFormatModal
            open={props.app.playlistModalOpen()}
            onClose={() => props.app.setPlaylistModalOpen(false)}
            onConfirm={props.app.onPlaylistConfirm}
          />
        </DeferredPanel>
      )}

      <ConfirmDialog
        open={props.app.pendingAction() != null}
        title="Discard changes?"
        message="Continue and discard the unsaved tag changes?"
        confirmLabel="Discard"
        danger
        onConfirm={props.app.confirmPendingAction}
        onCancel={() => props.app.setPendingAction(null)}
      />

      <ConfirmDialog
        open={props.app.renumberTracks.confirmationCount > 0}
        title="Renumber tracks?"
        message={`Sets Track to 1–${props.app.renumberTracks.confirmationCount} and Track Total to ${props.app.renumberTracks.confirmationCount} for the selected tracks visible in the table, in the order shown. Existing values will be overwritten.`}
        confirmLabel="Renumber"
        onConfirm={props.app.renumberTracks.confirm}
        onCancel={props.app.renumberTracks.cancel}
      />

      <ConfirmDialog
        open={props.app.analysis.md5Signing.count > 0}
        title="Add MD5 signatures?"
        message={`Writes the missing MD5 signature into ${props.app.analysis.md5Signing.count} FLAC ${props.app.analysis.md5Signing.count === 1 ? "file" : "files"}, after decoding each one completely. Only those 16 bytes change: the audio and tags stay as they are. Damaged files are skipped.`}
        confirmLabel="Add Signatures"
        onConfirm={() => void props.app.analysis.md5Signing.confirm()}
        onCancel={props.app.analysis.md5Signing.cancel}
      />

      <Show when={inspection.path()}>
        <DeferredPanel>
          <TrackInspector
            app={props.app}
            audio={inspection.audio()}
            path={inspection.path()!}
            choose={inspection.choose}
            close={() => inspection.choose(undefined)}
          />
        </DeferredPanel>
      </Show>
      <Show when={props.app.analysis.spectrogramReport}>
        {(report) => (
          <SpectrogramReport
            message={report().message}
            errors={report().errors}
            directories={report().directories}
            onClose={props.app.analysis.dismissSpectrogramReport}
          />
        )}
      </Show>

      {props.app.toastState.toast && (
        <div class={`toast ${props.app.toastState.toast.kind}`}>
          {props.app.toastState.toast.msg}
        </div>
      )}
    </div>
  );
}
