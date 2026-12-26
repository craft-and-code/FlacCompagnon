import { batch, createMemo, createSignal } from "solid-js";
import { useOneFileSpectrogram } from "../oneFile/useOneFileSpectrogram";
import type { FileAnalysis, PlaylistFormat } from "../types";
import { createConversionSession } from "./createConversionSession";
import { createPlaybackSession } from "./createPlaybackSession";
import { createReportActions } from "./createReportActions";
import { createSelectionActions } from "./createSelectionActions";
import { createTableActions } from "./createTableActions";
import { createWorkspace } from "./createWorkspace";
import type { TagPanelHandle } from "./TagPanel";
import {
  useMenuActions,
  useProgressEvents,
  useRevealWindow,
  useSuppressContextMenu,
} from "./useAppEvents";
import { useDiscogsCredential } from "./useDiscogsCredential";
import { useExports } from "./useExports";
import { useNativeDrop } from "./useNativeDrop";
import { usePlaybackQueue } from "./usePlaybackQueue";
import { useRenameFile } from "./useRenameFile";
import { useRenumberTracks } from "./useRenumberTracks";
import { useSpectrogramSettings } from "./useSpectrogramSettings";
import type { TableScrollHandle } from "./useTableWindow";
import { useTagPanelMode } from "./useTagPanelMode";
import { useTagTable } from "./useTagTable";
import { useToast } from "./useToast";
export function createAppState() {
  const toastState = useToast();
  const {
    searchQuery,
    resultFilter,
    resultFilters,
    clearResultFilters,
    setSearchQuery,
    cache,
    tagColumns,
    setRenderedPaths,
    analysis,
    orderedPaths,
    presence,
    visiblePaths,
    sort,
    onSortChange,
    manualOrder,
    reorderFiles,
    displayedFiles,
    filesInTableOrder,
    albumLevels,
    displayedPaths,
    selection,
    hasResults,
    selectedTagSets,
    selectedFormats,
    visibleSelectedPaths,
  } = createWorkspace(toastState);
  const discogsCredential = useDiscogsCredential(
    () => (message) => toastState.showToast(message, "error"),
  );
  const tagPanelRef = { current: null } as {
    current: TagPanelHandle | null;
  };
  const resultsTableRef = { current: null } as {
    current: TableScrollHandle | null;
  };
  const [playlistModalOpen, setPlaylistModalOpen] = createSignal(false);
  const [comparisonFiles, setComparisonFiles] = createSignal<FileAnalysis[] | null>(null);
  // Track the row currently being renamed inline.
  const [editingPath, setEditingPath] = createSignal<string | null>(null);
  const spectrogram = useSpectrogramSettings();
  const oneFile = useOneFileSpectrogram();
  const tagMode = useTagPanelMode();
  const {
    pendingAction,
    guardTagDraft,
    setPendingAction,
    guardedSelectRow,
    guardedSelectAll,
    guardedDeselectAll,
    guardedInvertSelection,
    guardedStartRename,
    cancelRename,
    confirmPendingAction,
  } = createSelectionActions({
    selection,
    orderedPaths,
    tagPanelRef,
    setEditingPath,
  });
  // `displayedPaths`, not `orderedPaths`: both the natural end-of-track
  // auto-advance and the footer's transport buttons should walk the table
  // exactly as it's currently shown — filtered and sorted — not the raw
  // import order. See `displayedPaths`'s own doc comment above.
  //
  // Playback rules (see `usePlayback`'s own doc comment for the full
  // rationale): zero or one visible selection plays through the table;
  // several visible selections restrict the queue when starting within them.
  // The chosen queue is captured when Play starts a session
  // (`usePlayback`'s `activeQueue`) — changing the selection while a track is
  // already playing has no effect on that session, only on the next one.
  const { playback, playbackOutput } = createPlaybackSession(
    () => displayedPaths(),
    () => selection.selectedPaths,
    toastState,
  );
  // Batch path, selection and cache changes before pruning can retire the old identity.
  const renameFileState = useRenameFile({
    get listedPaths() {
      return orderedPaths();
    },
    get onRenamed() {
      return (oldPath: string, newPath: string, newFileName: string) =>
        batch(() => {
          tagTable.moveDraft(oldPath, newPath);
          analysis.renameFile(oldPath, newPath, newFileName);
          selection.replacePath(oldPath, newPath);
          cache.invalidate([newPath]);
          setEditingPath(null);
        });
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  // An import captures source paths, so keep it out of an in-flight rename.
  const listedPaths = createMemo(() => new Set(orderedPaths()));
  const tagTable = useTagTable({
    enabled: analysis.tagsOnly,
    blocked: () => appBusy() || editingPath() != null || renumberTracks.busy,
    listed: listedPaths,
    missing: () => presence.missing,
    tags: cache.tags,
    onSaved: cache.invalidate,
    onToast: toastState.showToast,
  });
  const listBusy = () => analysis.busy || renameFileState.busy || tagTable.saving();
  const convert = createConversionSession(playback, toastState, listBusy);
  // Pointer overlays do not intercept native menu events or keyboard input.
  const appBusy = createMemo(() => listBusy() || convert.busy);
  const guardTagRows = (run: () => void, paths?: readonly string[]) => {
    if (tagTable.dirty(paths)) setPendingAction(() => run);
    else run();
  };
  const { relocateMissing, loadReport, pickAnalysisTargets, pickFolder, pickReport, pickAudioTargets, pickAudioFolder } =
    createReportActions({
      analysis,
      busy: appBusy,
      presence,
      cache,
      selection,
      toastState,
      guardTagDraft,
      guardTagRows,
    });
  const canSelectResults = createMemo(
    () => !convert.busy && !tagTable.saving() && (!analysis.busy || analysis.keepResultsWhileBusy),
  );
  // What the footer's transport buttons show/trigger — see the hook's own
  // doc comment for why it reads `activeQueue` rather than recomputing.
  const playbackQueue = usePlaybackQueue({
    get paused() {
      return playback.paused;
    },
    get enabled() {
      return !appBusy();
    },
    onError: (message) => toastState.showToast(message, "error"),
    get orderedPaths() {
      return displayedPaths();
    },
    get selectedPaths() {
      return selection.selectedPaths;
    },
    get nowPlaying() {
      return playback.nowPlaying;
    },
    get activeQueue() {
      return playback.activeQueue;
    },
    get play() {
      return playback.play;
    },
    get togglePause() {
      return playback.togglePause;
    },
    get stop() {
      return playback.stop;
    },
    get stepQueue() {
      return playback.stepQueue;
    },
  });
  const exports = useExports({
    get report() {
      return analysis.report;
    },
    get reportPath() {
      return analysis.reportPath;
    },
    get orderedFiles() {
      return filesInTableOrder();
    },
    get targets() {
      return analysis.targets;
    },
    get busy() {
      return appBusy();
    },
    playlistTags: cache.readSnapshot,
    get onToast() {
      return toastState.showToast;
    },
  });
  const drop = useNativeDrop({
    get busy() {
      return listBusy();
    },
    get converting() {
      return convert.busy;
    },
    get tagsOnly() {
      return analysis.tagsOnly();
    },
    tagPanelRef,
    get onAnalyze() {
      return analysis.analyze;
    },
    onOpenFiles: (paths) => void analysis.openFiles(paths),
    onPreviewFile: (path) => void oneFile.show(path),
    onLoadReport: loadReport,
    get onImportForConvert() {
      return convert.addTargets;
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  useProgressEvents(() => analysis.updateProgress);
  useRevealWindow();
  useSuppressContextMenu();
  const { deleteRow, reset, revealPaths, copyPaths } = createTableActions({
    analysis,
    playback,
    selection,
    displayedPaths,
    filesInTableOrder,
    busy: appBusy,
    canSelect: canSelectResults,
    resultsTableRef,
    guardedSelectRow,
    guardedSelectAll,
    guardedDeselectAll,
    guardTagDraft,
    guardTagRows,
    resetSearch: () => setSearchQuery(""),
    notify: (message, kind) => toastState.showToast(message, kind),
  });
  const generatePdf = (paths: readonly string[]) => {
    if (analysis.tagsOnly()) return;
    const selected = new Set(paths);
    void analysis.savePdfReport(filesInTableOrder().filter((file) => selected.has(file.path)));
  };
  const menuActions = createMemo(() => ({
    exportM3u: () => { if (!analysis.tagsOnly()) void exports.exportPlaylist("Simple"); },
    exportM3uExtended: () => { if (!analysis.tagsOnly()) void exports.exportPlaylist("Extended"); },
    exportCsv: () => { if (!analysis.tagsOnly()) void exports.exportReport("csv"); },
    exportJson: () => { if (!analysis.tagsOnly()) void exports.exportReport("json"); },
    exportPdf: () => generatePdf(selection.selectedPaths),
    openReport: () => void pickReport(),
    analyzeFolders: () => { if (!analysis.tagsOnly()) void pickFolder(); },
    openAudioFolder: () => void pickAudioFolder(),
    openFileSpectrogram: () => void oneFile.pick(),
    generateSpectrograms: () => {
      if (!analysis.tagsOnly()) void analysis.generateSpectrograms(spectrogram.size, spectrogram.color);
    },
    measureAlbumLoudness: () => {
      if (!analysis.tagsOnly()) void analysis.measureAlbumLoudness(selection.selectedPaths);
    },
    addMissingMd5: () => { if (!analysis.tagsOnly()) analysis.md5Signing.open(selection.selectedPaths); },
    compareSelectedFiles: () => {
      if (analysis.tagsOnly()) return;
      const paths = visibleSelectedPaths();
      setComparisonFiles(
        paths.length === 2 ? displayedFiles().filter((file) => paths.includes(file.path)) : [],
      );
    },
    reset,
    setSpectrogramSize: spectrogram.setSize,
    setSpectrogramColor: spectrogram.setColor,
    setSpectrogramSpeed: spectrogram.setSpeed,
    setSpectrogramLoad: spectrogram.setLoad,
  }));
  useMenuActions(
    () => menuActions(),
    () => !appBusy(),
  );
  const onPlaylistConfirm = (format: PlaylistFormat) => {
    setPlaylistModalOpen(false);
    void exports.exportPlaylist(format);
  };
  const renumberTracks = useRenumberTracks({
    get report() {
      return analysis.report;
    },
    get visibleSelectedPaths() {
      return visibleSelectedPaths();
    },
    get blocked() {
      return appBusy();
    },
    get stage() {
      if (!analysis.tagsOnly()) return undefined;
      return (paths: string[]) => {
        if (!tagTable.canEdit(paths)) {
          toastState.showToast("The selected tracks are not available for tag editing.", "error");
          return;
        }
        batch(() => paths.forEach((path, index) => {
          tagTable.stageLookup([path], { track: String(index + 1), track_total: String(paths.length) }, null);
        }));
      };
    },
    get onSaved() {
      return cache.invalidate;
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  const submitRename = (path: string, newStem: string) => {
    if (appBusy()) return;
    // A rename mid-playback would leave `nowPlaying` pointing at a path
    // that no longer exists — sidestepped by just stopping first, the same
    // way deleting the currently-playing row already does.
    playback.stopIfPlaying(path);
    void renameFileState.rename(path, newStem);
  };
  return {
    appBusy,
    canSelectResults,
    hasResults,
    analysis,
    setSearchQuery,
    selection,
    guardedSelectAll,
    guardedDeselectAll,
    guardedInvertSelection,
    guardTagDraft,
    renumberTracks,
    pickAnalysisTargets,
    pickAudioTargets,
    tagTable,
    exports,
    setPlaylistModalOpen,
    spectrogram,
    oneFile,
    menuActions,
    comparisonFiles,
    closeComparison: () => setComparisonFiles(null),
    generatePdf,
    convert,
    presence,
    relocateMissing,
    tagPanelRef,
    tagMode,
    selectedTagSets,
    selectedFormats,
    drop,
    discogsCredential,
    cache,
    tagColumns,
    setRenderedPaths,
    toastState,
    visiblePaths,
    resultsTableRef,
    searchQuery,
    resultFilter,
    resultFilters,
    clearResultFilters,
    playback,
    displayedFiles,
    filesInTableOrder,
    albumLevels,
    sort,
    onSortChange,
    manualOrder,
    reorderFiles,
    editingPath,
    renameFileState,
    guardedSelectRow,
    guardedStartRename,
    cancelRename,
    submitRename,
    deleteRow,
    revealPaths,
    copyPaths,
    playbackQueue,
    playbackOutput,
    playlistModalOpen,
    onPlaylistConfirm,
    pendingAction,
    confirmPendingAction,
    setPendingAction,
    visibleSelectedPaths,
  };
}
