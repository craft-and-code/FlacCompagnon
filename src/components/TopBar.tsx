import { Button } from "@phemios/ui";
import { createSignal } from "solid-js";
// The action bar. Buttons report upwards; only the search input's text is
// local so it stays responsive while the parent filters a large table.
import {
  ArrowLeftRight,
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
import "./TopBar.css";
export interface TopBarProps {
  busy: boolean;
  hasReport: boolean;
  canGenerateSpectrograms: boolean;
  /// Filters which rows the table *renders* — see ResultsTable's
  /// `visiblePaths`. Matches everything a row displays (format, bit depth,
  /// detections, tags, ...), not just the file name — see `fileSearchFields`. Never
  /// touches playback, selection, drag order or exports, which all keep
  /// working off the full list.
  onSearchChange: (query: string) => void;
  /// The trash action targets this selection; renumbering needs at least two tracks.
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
  /// Opens the confirmation dialog; the actual write happens after the user
  /// confirms (see App.tsx) since it overwrites Track/Track Total tags.
  onRenumberTracks: () => void;
  onPick: () => void;
  onSave: () => void;
  onExportPlaylist: () => void;
  onGenerateSpectrograms: () => void;
  onReset: () => void;
  /// Opens the conversion panel (right-hand side, mirroring the tag panel).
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
  const [searchText, setSearchText] = createSignal("");
  // The input can repaint before a large results table is filtered or restored.
  // Its own text stays urgent; only the parent-owned filter is deferred.
  const changeSearch = (value: string) => {
    setSearchText(value);
    (() => props.onSearchChange(value))();
  };
  return (
    <header class="topbar">
      <div class="topbar-search">
        <Search class="topbar-search-icon" size={14} strokeWidth={1.8} aria-hidden="true" />
        <input
          ref={(element) => {
            searchInputRef.current = element;
          }}
          type="text"
          placeholder="Filter…"
          value={searchText()}
          disabled={!props.hasReport}
          onInput={(ev) => changeSearch(ev.target.value)}
        />
        {/* Only rendered once there's something to clear, and even then only
            revealed on hover (see .topbar-search:hover in TopBar.css) — a
            permanently visible cross here read as a delete affordance, which
            this isn't: it just resets the display filter. Refocusing the
            field afterwards (rather than leaving focus on the now-vanished
            button) means typing a new query doesn't need an extra click. */}
        {searchText() && (
          <IconButton
            icon={<X size={12} strokeWidth={2} />}
            title="Clear filter"
            variant="close"
            class="topbar-search-clear"
            onClick={() => {
              changeSearch("");
              searchInputRef.current?.focus();
            }}
          />
        )}
      </div>
      {/* Sized to match .topbar-search's height rather than the standard
                20×20 .icon-btn box (see .topbar-toolbtn in TopBar.css) — the same
                fix the renumber button below already needed: ListOrdered's small
                "1 2 3" glyphs read as noise at the standard size, and once one
                button in this row was bumped up, leaving these two at the smaller
                size would look like an oversight rather than a choice. */}
      <div class="topbar-selection-actions">
        <IconButton
          icon={<CheckSquare size={17} strokeWidth={1.7} />}
          title="Select all tracks"
          class="topbar-toolbtn"
          disabled={props.busy || !props.hasReport}
          onClick={props.onSelectAll}
        />
        <IconButton
          icon={<Square size={17} strokeWidth={1.7} />}
          title="Deselect all"
          class="topbar-toolbtn"
          disabled={props.busy || props.selectedCount === 0}
          onClick={props.onDeselectAll}
        />
        <IconButton
          icon={<ArrowLeftRight size={16} strokeWidth={1.7} />}
          title="Invert selection"
          class="topbar-toolbtn"
          disabled={props.busy || !props.hasReport}
          onClick={props.onInvertSelection}
        />
      </div>
      <IconButton
        icon={<ListOrdered size={20} strokeWidth={1.6} />}
        title={
          props.selectedCount < 2
            ? "Select at least two tracks to renumber"
            : `Renumber ${props.selectedCount} selected tracks 1–${props.selectedCount}`
        }
        class="topbar-toolbtn"
        disabled={props.busy || props.renumberBusy || props.selectedCount < 2}
        onClick={props.onRenumberTracks}
      />
      <IconButton
        icon={<ListMusic size={19} strokeWidth={1.6} />}
        title="Export playlist…"
        class="topbar-toolbtn"
        disabled={props.busy || !props.hasReport}
        onClick={props.onExportPlaylist}
      />
      <IconButton
        icon={<Repeat size={17} strokeWidth={1.7} />}
        title="Convert files…"
        class="topbar-toolbtn"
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
          icon={<Save size={16} strokeWidth={1.7} />}
          title="Write the current listing back over the report it was loaded from"
          class="topbar-toolbtn"
          disabled={props.busy}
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
        <Button disabled={props.busy} onClick={props.onPick} tone="primary">
          Add titles…
        </Button>
        <Button disabled={props.busy || !props.hasReport} onClick={props.onSave} tone="secondary">
          Save…
        </Button>
        <Button
          disabled={props.busy || !props.canGenerateSpectrograms}
          title="Generate lossless PNG spectrograms"
          onClick={props.onGenerateSpectrograms}
          tone="secondary"
        >
          Generate spectrograms
        </Button>
      </div>
    </header>
  );
}
