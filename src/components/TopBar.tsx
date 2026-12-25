import { Button } from "@phemios/ui";
// The action bar reads the workspace query so clearing the list also clears the input.
import {
  ArrowLeftRight,
  AudioLines,
  CheckSquare,
  FolderSearch,
  ListMusic,
  ListOrdered,
  RefreshCw,
  Repeat,
  Save,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-solid";
import { IconButton } from "./IconButton";
import { ResultFilterMenu, type ResultFilterOption } from "./ResultFilterMenu";
import "./TopBar.css";
export interface TopBarProps {
  busy: boolean;
  exportBusy: boolean;
  hasReport: boolean;
  tagsOnly?: boolean;
  tagActions?: {
    canPreview: boolean;
    onPreview: () => void;
    canSave: boolean;
    pendingCount: number;
    onSave: () => void;
  };
  canLookup?: boolean;
  onSearchTags?: () => void;
  selectionEnabled: boolean;
  searchQuery: string;
  resultFilters: readonly ResultFilterOption[];
  onClearResultFilters: () => void;
  /// Filters which rows the table *renders* — see ResultsTable's
  /// `visiblePaths`. Matches everything a row displays (format, bit depth,
  /// detections, tags, ...), not just the file name — see `fileSearchFields`. Never
  /// touches playback, selection, drag order or exports, which all keep
  /// working off the full list.
  onSearchChange: (query: string) => void;
  /// The trash action targets the full selection.
  selectedCount: number;
  /// Selecting, deselecting or inverting can each discard an unsaved tag edit
  /// the same way clicking a different row does, so App.tsx routes all three
  /// through the same confirmation guard rather than calling the selection
  /// hook directly — the tag panel's own close button goes through the same
  /// guard as `onDeselectAll` too.
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onInvertSelection: () => void;
  renumberBusy: boolean;
  renumberCount: number;
  /// Opens the confirmation dialog; the actual write happens after the user
  /// confirms (see App.tsx) since it overwrites Track/Track Total tags.
  onRenumberTracks: () => void;
  onPick: () => void;
  onSave: () => void;
  onExportPlaylist: () => void;
  onReset: () => void;
  /// Opens the conversion panel (right-hand side, mirroring the tag panel).
  convertOpen: boolean;
  onOpenConvert: () => void;
  /// Re-checks that every listed file is still on disk. Separated from the
  /// buttons around it by a gap: it acts on the *listing* rather than on the
  /// audio, which is a different kind of action and shouldn't read as one
  /// more export.
  onRefreshPresence: () => void;
  /// True while that check is running.
  checkingPresence: boolean;
  /// How many listed files were not found. Drives whether the relocate button
  /// is offered at all — with nothing missing it has nothing to do.
  missingCount: number;
  /// Asks for a folder and repoints the missing rows at the files found there.
  onRelocateMissing: () => void;
  /// True when the listing came from a `.json` report, which is the only case
  /// where there is a file to write back over.
  canUpdateReport: boolean;
  onUpdateReport: () => void;
}
export function TopBar(props: TopBarProps) {
  const searchInputRef = { current: null } as {
    current: HTMLInputElement | null;
  };
  return (
    <header class="topbar">
      <div class="topbar-search-tools">
        <div class="topbar-search">
          <Search class="topbar-search-icon" size={14} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={(element) => {
              searchInputRef.current = element;
            }}
            type="text"
            placeholder="Filter…"
            value={props.searchQuery}
            disabled={!props.hasReport}
            onInput={(ev) => props.onSearchChange(ev.currentTarget.value)}
          />
          {/* Only rendered once there's something to clear, and even then only
              revealed on hover (see .topbar-search:hover in TopBar.css) — a
              permanently visible cross here read as a delete affordance, which
              this isn't: it just resets the display filter. Refocusing the
              field afterwards (rather than leaving focus on the now-vanished
              button) means typing a new query doesn't need an extra click. */}
          {props.searchQuery && (
            <IconButton
              icon={<X size={12} strokeWidth={2} />}
              title="Clear filter"
              variant="close"
              class="topbar-search-clear"
              onClick={() => {
                props.onSearchChange("");
                searchInputRef.current?.focus();
              }}
            />
          )}
        </div>
        <div class="topbar-selection-actions">
          <IconButton
            icon={<CheckSquare size={17} strokeWidth={1.7} />}
            title="Select all tracks"
            class="topbar-toolbtn"
            disabled={!props.selectionEnabled || !props.hasReport}
            onClick={props.onSelectAll}
          />
          <IconButton
            icon={<Square size={17} strokeWidth={1.7} />}
            title="Deselect all"
            class="topbar-toolbtn"
            disabled={!props.selectionEnabled || props.selectedCount === 0}
            onClick={props.onDeselectAll}
          />
          <IconButton
            icon={<ArrowLeftRight size={16} strokeWidth={1.7} />}
            title="Invert selection"
            class="topbar-toolbtn"
            disabled={!props.selectionEnabled || !props.hasReport}
            onClick={props.onInvertSelection}
          />
        </div>
        {!props.tagsOnly && (
          <ResultFilterMenu
            filters={props.resultFilters}
            onClear={props.onClearResultFilters}
            disabled={!props.hasReport}
          />
        )}
      </div>

      <IconButton
        icon={<ListOrdered size={20} strokeWidth={1.6} />}
        title={
          props.renumberCount < 2
            ? "Select at least two visible tracks to renumber"
            : `Renumber ${props.renumberCount} visible selected tracks 1–${props.renumberCount}`
        }
        class="topbar-toolbtn"
        disabled={props.busy || props.renumberBusy || props.renumberCount < 2}
        onClick={props.onRenumberTracks}
      />
      {!props.tagsOnly && (
        <IconButton
          icon={<ListMusic size={19} strokeWidth={1.6} />}
          title="Export playlist…"
          class="topbar-toolbtn"
          disabled={props.busy || props.exportBusy || !props.hasReport}
          onClick={props.onExportPlaylist}
        />
      )}
      <IconButton
        icon={<Repeat size={17} strokeWidth={1.7} />}
        title="Convert files…"
        class="topbar-toolbtn"
        pressed={props.convertOpen}
        disabled={props.busy}
        onClick={props.onOpenConvert}
      />
      <span class="topbar-gap" />
      <IconButton
        icon={
          <RefreshCw
            size={16}
            strokeWidth={1.7}
            class={props.checkingPresence ? "topbar-spinning" : undefined}
          />
        }
        title="Check that every listed file is still on disk"
        class="topbar-toolbtn"
        disabled={props.busy || !props.hasReport || props.checkingPresence}
        onClick={props.onRefreshPresence}
      />
      {/* Both only make sense once something is actually wrong or reloadable,
                so they stay out of the way otherwise rather than sitting greyed out
                — the bar is already dense. */}
      {props.missingCount > 0 && (
        <IconButton
          icon={<FolderSearch size={16} strokeWidth={1.7} />}
          title={`Locate the ${props.missingCount} missing file${props.missingCount === 1 ? "" : "s"} in another folder`}
          class="topbar-toolbtn"
          disabled={props.busy}
          onClick={props.onRelocateMissing}
        />
      )}
      {props.canUpdateReport && (
        <IconButton
          icon={<Save size={18} strokeWidth={1.6} />}
          title="Write the current listing back over the report it was loaded from"
          class="topbar-toolbtn"
          disabled={props.busy || props.exportBusy}
          onClick={props.onUpdateReport}
        />
      )}
      <span class="topbar-gap" aria-hidden="true" />
      <IconButton
        icon={<Trash2 size={17} strokeWidth={1.7} />}
        title={
          props.selectedCount > 0
            ? `Remove ${props.selectedCount} selected track${props.selectedCount === 1 ? "" : "s"} from the list`
            : "Clear the list"
        }
        class="topbar-toolbtn"
        variant="danger"
        disabled={props.busy || !props.hasReport}
        onClick={props.onReset}
      />
      <div class="topbar-actions">
        <Button disabled={props.busy} onClick={props.onPick} tone="secondary">
          {props.tagsOnly ? "Add files…" : "Add titles…"}
        </Button>
        {props.tagsOnly ? (
          <>
            <Button
              icon={<Search aria-hidden="true" size={16} />}
              title="Look up tags on MusicBrainz or Discogs for the selection"
              disabled={!props.canLookup}
              onClick={props.onSearchTags}
              tone="secondary"
            >
              Search online…
            </Button>
            <Button
              icon={<AudioLines aria-hidden="true" size={16} />}
              title="Open the selected file’s spectrogram"
              disabled={props.busy || !props.tagActions?.canPreview}
              onClick={props.tagActions?.onPreview}
              tone="secondary"
            >
              Spectrogram…
            </Button>
            <Button
              icon={<Save aria-hidden="true" size={16} />}
              disabled={!props.tagActions?.canSave}
              onClick={props.tagActions?.onSave}
              tone="primary"
            >
              Save tags{props.tagActions?.pendingCount ? ` (${props.tagActions.pendingCount})` : ""}
            </Button>
          </>
        ) : (
          <Button
            disabled={props.busy || props.exportBusy || !props.hasReport}
            onClick={props.onSave}
            tone="secondary"
          >
            Save…
          </Button>
        )}
      </div>
    </header>
  );
}
