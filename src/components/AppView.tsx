import { createEffect, createSignal, lazy, Show } from "solid-js";
// Application root: owns the state several features share, and wires the
// pieces together. Anything with real logic of its own lives in a hook or a
// component under src/components — this file should stay readable as a
// description of the app's shape.
import "../App.css";
import { ConfirmDialog } from "./ConfirmDialog";
import type { createAppState } from "./createAppState";
import { ConvertSidebar, TagSidebar } from "./AppSidebars";
import { DeferredPanel } from "./DeferredPanel";
import { Dropzone } from "./Dropzone";
import { OneFileSpectrogram } from "../oneFile/OneFileSpectrogram";
import { AnalysisProgress } from "./AnalysisProgress";
import { DropGuard } from "./Progress";
import { SpectrogramReport } from "./SpectrogramReport";
import { useTrackInspection } from "./useTrackInspection";
import { TopBar } from "./TopBar";
import { WorkspaceListing } from "./WorkspaceListing";
// These panels are absent from the initial screen; load their code and CSS
// only when needed, without delaying window reveal or native event listeners.
const TagTableLookup = lazy(() => import("./TagTableLookup").then((m) => ({ default: m.TagTableLookup })));
const TrackInspector = lazy(() => import("../inspection/TrackInspector"));
const PlaylistFormatModal = lazy(() =>
  import("./PlaylistFormatModal").then((m) => ({ default: m.PlaylistFormatModal })),
);
/** Desktop layout reads the live session without owning backend state. */
export function AppView(props: { app: ReturnType<typeof createAppState> }) {
  const inspection = useTrackInspection(props.app);
  const tagsOnly = props.app.analysis.tagsOnly;
  const [lookupOpen, setLookupOpen] = createSignal(false);
  createEffect(() => {
    if (!tagsOnly()) setLookupOpen(false);
  });
  const lookupPaths = props.app.visibleSelectedPaths;
  const canLookup = () => props.app.tagTable.canEdit(lookupPaths());
  const previewPath = () => {
    const paths = lookupPaths();
    if (paths.length === 1 && !props.app.presence.missing.has(paths[0])) return paths[0];
  };
  const pickAudio = () => void props.app.pickAudioTargets();
  const pickAnalysis = () => void props.app.pickAnalysisTargets();
  return (
    <div id="app">
      <TopBar
        busy={props.app.appBusy()}
        exportBusy={props.app.exports.exporting()}
        hasReport={props.app.hasResults()}
        selectionEnabled={props.app.canSelectResults()}
        searchQuery={props.app.searchQuery()}
        resultFilters={props.app.resultFilters}
        onClearResultFilters={props.app.clearResultFilters}
        onSearchChange={props.app.setSearchQuery}
        selectedCount={props.app.selection.selectedPaths.length}
        onSelectAll={props.app.guardedSelectAll}
        onDeselectAll={props.app.guardedDeselectAll}
        onInvertSelection={props.app.guardedInvertSelection}
        renumberBusy={props.app.renumberTracks.busy}
        renumberCount={props.app.visibleSelectedPaths().length}
        onRenumberTracks={props.app.renumberTracks.open}
        tagsOnly={tagsOnly()}
        canLookup={canLookup()}
        onSearchTags={() => { if (canLookup()) setLookupOpen(true); }}
        onPick={tagsOnly() ? pickAudio : pickAnalysis}
        tagActions={{
          canPreview: !!previewPath(),
          onPreview: () => {
            const path = previewPath();
            if (path && !props.app.appBusy()) void props.app.oneFile.show(path);
          },
          canSave: props.app.tagTable.canSave(),
          pendingCount: props.app.tagTable.pendingCount(),
          onSave: () => void props.app.tagTable.save(),
        }}
        onSave={() => void props.app.exports.saveReport()}
        onExportPlaylist={() => props.app.setPlaylistModalOpen(true)}
        onReset={props.app.menuActions().reset}
        convertOpen={props.app.convert.open}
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
          <TagSidebar app={props.app} onClose={inspection.closeTags} />
        )}

        <div class="main-col">
          {props.app.analysis.importError && (
            <p class="analysis-import-error" role="alert">
              {props.app.analysis.importError}
            </p>
          )}
          {!props.app.hasResults() && !props.app.analysis.busy && (
            <div class="start-dropzones">
              <Dropzone
                kind="list"
                dragOver={props.app.drop.overList}
                onPick={pickAnalysis}
              />
              <div class="start-dropzones-side">
                <Dropzone
                  kind="preview"
                  dragOver={props.app.drop.overPreview}
                  onPick={props.app.menuActions().openFileSpectrogram}
                />
                <Dropzone
                  kind="tags"
                  dragOver={props.app.drop.overTags}
                  onPick={pickAudio}
                />
              </div>
            </div>
          )}

          {props.app.hasResults() &&
            (!props.app.analysis.busy || props.app.analysis.keepResultsWhileBusy) &&
            props.app.analysis.report && (
              <WorkspaceListing app={props.app} inspection={inspection} />
            )}

          {props.app.analysis.busy && (
            <AnalysisProgress
              monitor={props.app.analysis.monitor}
              label={props.app.analysis.progressLabel}
              percent={props.app.analysis.progressPercent}
              measuringAlbum={props.app.analysis.measuringAlbum}
              cancelDisabled={props.app.analysis.cancelling}
              onCancel={props.app.analysis.canCancel ? props.app.analysis.cancelTask : undefined}
              onToast={props.app.toastState.showToast}
            />
          )}
        </div>

        {props.app.convert.open && <ConvertSidebar app={props.app} />}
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
                : props.app.analysis.openingFiles
                  ? "Opening audio files — please wait before dropping files"
                  : props.app.tagTable.saving()
                    ? "Saving tags — please wait before dropping files"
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
        message={`Sets Track to 1–${props.app.renumberTracks.confirmationCount} and Track Total to ${props.app.renumberTracks.confirmationCount} for the selected tracks visible in the table, in the order shown. ${tagsOnly() ? "Save tags writes the new numbers." : "Existing values will be overwritten."}`}
        confirmLabel="Renumber"
        onConfirm={props.app.renumberTracks.confirm}
        onCancel={props.app.renumberTracks.cancel}
      />

      <ConfirmDialog
        open={props.app.analysis.md5Signing.count > 0}
        title="Add MD5 signatures?"
        message={`Re-encodes ${props.app.analysis.md5Signing.count} FLAC ${props.app.analysis.md5Signing.count === 1 ? "file" : "files"} losslessly at the original bit depth and sample rate. Each verified result replaces its original file with the tags preserved. Damaged files are skipped.`}
        confirmLabel="Add Signatures"
        onConfirm={() => void props.app.analysis.md5Signing.confirm()}
        onCancel={props.app.analysis.md5Signing.cancel}
      />

      <Show when={tagsOnly()}>
        <DeferredPanel>
          <TagTableLookup
            open={lookupOpen()}
            paths={lookupPaths()}
            tags={props.app.cache.tagSetsFor(lookupPaths())}
            credential={props.app.discogsCredential}
            onClose={() => setLookupOpen(false)}
            onStage={props.app.tagTable.stageLookup}
            onToast={props.app.toastState.showToast}
          />
        </DeferredPanel>
      </Show>
      <Show when={!tagsOnly() && inspection.path()}>
        <DeferredPanel>
          <TrackInspector
            app={props.app}
            audio={inspection.audio()}
            path={inspection.path()!}
            initialFinding={inspection.initialFinding()}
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
      <OneFileSpectrogram
        oneFile={props.app.oneFile}
        analyzingDisabled={props.app.appBusy()}
        onAnalyze={tagsOnly() ? undefined : (path) => void props.app.analysis.analyze([path])}
      />

      {props.app.toastState.toast && (
        <div class={`toast ${props.app.toastState.toast.kind}`}>
          {props.app.toastState.toast.msg}
        </div>
      )}
    </div>
  );
}
