import { batch, createMemo, createSignal } from "solid-js";
import type { PlaylistFormat } from "../types";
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
import { useToast } from "./useToast";
export function createAppState() {
  const toastState = useToast();
  const {
    searchQuery,
    setSearchQuery,
    cache,
    analysis,
    orderedPaths,
    presence,
    visiblePaths,
    sort,
    onSortChange,
    displayedFiles,
    displayedPaths,
    selection,
    hasResults,
    selectedTagSets,
    selectedFormats,
    orderedSelectedPaths,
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
  const [renumberConfirmOpen, setRenumberConfirmOpen] = createSignal(false);
  // Which row's name is currently an editable field — the results table's
  // "click twice on the name" rename. `null` for every row rendering its
  // plain name cell as usual.
  const [editingPath, setEditingPath] = createSignal<string | null>(null);
  const spectrogram = useSpectrogramSettings();
  const {
    pendingAction,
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
  const { relocateMissing, updateLoadedReport, pickFolder } = createReportActions({
    analysis,
    presence,
    cache,
    selection,
    toastState,
  });
  // `displayedPaths`, not `orderedPaths`: both the natural end-of-track
  // auto-advance and the footer's transport buttons should walk the table
  // exactly as it's currently shown — filtered and sorted — not the raw
  // import order. See `displayedPaths`'s own doc comment above.
  //
  // Playback rules (see `usePlayback`'s own doc comment for the full
  // rationale): no selection plays the whole table from the top; one row
  // selected starts there and still plays on to the end; several rows
  // selected play just that selection, in table order, and stop once it's
  // exhausted. Whichever applies is decided once, when Play starts a session
  // (`usePlayback`'s `activeQueue`) — changing the selection while a track is
  // already playing has no effect on that session, only on the next one.
  const { playback, playbackOutput } = createPlaybackSession(
    () => displayedPaths(),
    () => selection.selectedPaths,
    toastState,
    () => analysis.orderedFiles,
  );
  const convert = createConversionSession(playback, toastState);
  // Pointer overlays do not intercept native menu events or keyboard input.
  // All entry points share the toolbar's availability state.
  const appBusy = createMemo(() => analysis.busy || convert.busy);
  const shortcutOptions = createMemo(() => ({ enabled: !appBusy() }));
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
    get orderedFiles() {
      return analysis.orderedFiles;
    },
    get targets() {
      return analysis.targets;
    },
    get busy() {
      return appBusy();
    },
    get tags() {
      return cache.tags;
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  const drop = useNativeDrop({
    get busy() {
      return analysis.busy;
    },
    get converting() {
      return convert.busy;
    },
    tagPanelRef,
    get onAnalyze() {
      return analysis.analyze;
    },
    get onLoadReport() {
      return analysis.loadReport;
    },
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
  const { deleteRow, reset } = createTableActions({
    analysis,
    playback,
    selection,
    displayedPaths,
    shortcutOptions,
    resultsTableRef,
    guardedSelectRow,
    guardedSelectAll,
    guardedDeselectAll,
    resetSearch: () => setSearchQuery(""),
  });
  const menuActions = createMemo(() => ({
    exportM3u: () => void exports.exportPlaylist("Simple"),
    exportM3uExtended: () => void exports.exportPlaylist("Extended"),
    exportCsv: () => void exports.exportReport("csv"),
    exportJson: () => void exports.exportReport("json"),
    reset,
    setSpectrogramSize: spectrogram.setSize,
    setSpectrogramColor: spectrogram.setColor,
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
    get onSaved() {
      return cache.invalidate;
    },
    get onToast() {
      return toastState.showToast;
    },
  });
  const confirmRenumber = () => {
    setRenumberConfirmOpen(false);
    void renumberTracks.renumber(orderedSelectedPaths());
  };
  // Batch path, selection and cache changes before pruning can retire the old identity.
  const renameFileState = useRenameFile({
    get onRenamed() {
      return (oldPath: string, newPath: string, newFileName: string) =>
        batch(() => {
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
  const submitRename = (path: string, newStem: string) => {
    // A rename mid-playback would leave `nowPlaying` pointing at a path
    // that no longer exists — sidestepped by just stopping first, the same
    // way deleting the currently-playing row already does.
    playback.stopIfPlaying(path);
    void renameFileState.rename(path, newStem);
  };
  return {
    appBusy,
    hasResults,
    analysis,
    setSearchQuery,
    selection,
    guardedSelectAll,
    guardedDeselectAll,
    guardedInvertSelection,
    renumberTracks,
    setRenumberConfirmOpen,
    pickFolder,
    exports,
    setPlaylistModalOpen,
    spectrogram,
    menuActions,
    convert,
    presence,
    relocateMissing,
    updateLoadedReport,
    tagPanelRef,
    selectedTagSets,
    selectedFormats,
    drop,
    discogsCredential,
    cache,
    toastState,
    visiblePaths,
    resultsTableRef,
    searchQuery,
    playback,
    displayedFiles,
    sort,
    onSortChange,
    editingPath,
    renameFileState,
    guardedSelectRow,
    guardedStartRename,
    cancelRename,
    submitRename,
    deleteRow,
    playbackQueue,
    playbackOutput,
    playlistModalOpen,
    onPlaylistConfirm,
    pendingAction,
    confirmPendingAction,
    setPendingAction,
    renumberConfirmOpen,
    orderedSelectedPaths,
    confirmRenumber,
  };
}
