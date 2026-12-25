import { For, Show, createMemo } from "solid-js";
import { FilenameCell } from "./FilenameCell";
// One row of the results table.
//
// The thumbnail is `undefined` until its tags load in the background, which
// renders the same placeholder as "no cover at all" — so the row appears
// immediately and fills in later without needing a distinct loading state.
import { GripVertical, Music, Play, Search, Square, Trash2, Undo2 } from "lucide-solid";
import { coverDataUrl, playbackActionLabel } from "../format";
import type { Finding } from "../inspection/evidence";
import type { CoverArt, FileAnalysis, TagSet } from "../types";
import { IconButton } from "./IconButton";
import { LiveEqualizerBars } from "./LiveEqualizerBars";
import type { ColumnDef } from "./resultColumns";
import { TagTableCell } from "./TagTableCell";
import { tagDraftPictures } from "./tagTableDraft";
import type { TagTableColumn } from "./tagTableColumns";
import type { useTagTable } from "./useTagTable";
import { ResultFilterBadge } from "./ResultFilterBadge";
import type { ResultFilterControls } from "./resultFilters";
import "./ResultRow.css";
export interface ResultRowProps {
  file: FileAnalysis;
  rowIndex: number;
  cover: CoverArt | null | undefined;
  /// This file's tags, for the optional tag-derived columns — `null` until
  /// loaded (or if it has none/failed to read), same contract as `cover`.
  tag: TagSet | null | undefined;
  /// Everything between the fixed filename cell and the fixed delete button,
  /// shown/hidden/ordered from the header's right-click menu — see
  /// resultColumns.tsx. Drives both the cell count (this row's `colSpan` on
  /// an error, and the header's own column count in ResultsTable) and what
  /// actually renders here.
  columns: ColumnDef[];
  tagEditor?: ReturnType<typeof useTagTable>;
  tagColumns?: readonly TagTableColumn[];
  filterControls?: ResultFilterControls;
  playing: boolean;
  dop?: boolean;
  /// Set together with `playing` — identifies which `playback://level` events
  /// belong to this row's track (see `LiveEqualizerBars`).
  playingRequestId: number | null;
  selected: boolean;
  /// Faded placeholder look while this row is being dragged elsewhere.
  dragging: boolean;
  /// Insertion marker during a drag.
  dropEdge: "before" | "after" | null;
  /// Shows an editable field instead of plain text — ResultsTable decides
  /// when this turns on (a second, well-spaced click on an already-sole-
  /// selected row's name; see its `RENAME_CLICK_GAP_MS`).
  editing: boolean;
  /// True while a submitted rename is still in flight — the field goes
  /// read-only (not `disabled`: a disabled input forces a blur in most
  /// browsers, which would fire `onCancelRename` mid-request).
  renameBusy: boolean;
  canRename: boolean;
  trackActionsDisabled: boolean;
  /// The file is no longer at `file.path`. Frontend-only, never part of the
  /// analysis or of any export — see useMissingFiles.ts.
  missing: boolean;
  onReveal: () => void;
  onTogglePlay: () => void;
  onDelete: () => void;
  /// Escape, or clicking anywhere else (the field's blur) — discards
  /// whatever was typed.
  onCancelRename: () => void;
  onSubmitRename: (newStem: string) => void;
  /// Starts a row drag — wired only to the drag-handle cell (the dots
  /// before the reveal button), not the row as a whole. Hovering *anywhere*
  /// on the row used to show a grab cursor, but a handful of cells
  /// (`.has-tip`, for the filename's full-path tooltip and several detection
  /// columns) set `cursor: help` on themselves, which — being more specific
  /// than the row's own cursor rule — silently won there instead, so those
  /// cells looked undraggable even though the row could still be picked up
  /// from them. A dedicated handle removes the ambiguity: it's the only
  /// place the cursor changes, and the only place a drag can start.
  onMouseDown: (ev: MouseEvent) => void;
  onInspect: (finding?: Finding) => void;
  onRowClick: (ev: MouseEvent) => void;
  onContextMenu: (ev: MouseEvent) => void;
}
/// Row buttons must not also start a drag or change the selection, so they
/// swallow both events before they reach the row.
function stop(ev: MouseEvent) {
  ev.stopPropagation();
}
function rowClass(selected: boolean, dragging: boolean, dropEdge: "before" | "after" | null) {
  const parts: string[] = [];
  if (selected) parts.push("selected");
  if (dragging) parts.push("dragging");
  if (dropEdge) parts.push(dropEdge === "before" ? "drop-before" : "drop-after");
  return parts.join(" ");
}
export function ResultRow(props: ResultRowProps) {
  const artworkDraft = () => props.tagEditor?.draft(props.file.path);
  const pendingCover = () => !!artworkDraft()?.artwork.size;
  const url = createMemo(() => {
    const draft = artworkDraft();
    if (!draft?.artwork.size) return props.cover ? coverDataUrl(props.cover) : null;
    const pictures = tagDraftPictures(props.tag?.pictures ?? [], draft);
    const cover = pictures.find((picture) => picture.picture_type === "CoverFront") ?? pictures[0];
    return cover ? coverDataUrl(cover) : null;
  });
  // The only place the row can be picked up — see `onMouseDown`'s doc
  // comment above for why this replaced a whole-row grab cursor. Not an
  // `IconButton`: it has no click of its own (only a drag), so it skips that
  // component's hover background/click-target box and just changes the
  // cursor, kept as narrow as the glyph itself so this column doesn't widen
  // the table next to the other 32px icon columns.
  const dragHandleCell = () => (
    <td class="drag-handle" onMouseDown={props.onMouseDown}>
      <GripVertical size={11} strokeWidth={1.6} aria-hidden="true" />
    </td>
  );
  const revealCell = () => (
    <td class="reveal">
      <IconButton
        // Lucide's Search glyph isn't vertically balanced within its own
        // 24×24 box: the magnifying glass's circle (the icon's actual visual
        // weight) is centered a full unit above the box's true center, with
        // only the thin diagonal handle reaching down to square up the
        // bounding box on paper — so flush-centering the box (which is
        // otherwise pixel-exact here, 20 − 14 = 6, an even remainder) still
        // reads as sitting slightly high. Same class of fix as the play
        // button's own icon nudge (PlaybackTransport.tsx): nudge the glyph,
        // not the box.
        icon={<Search size={14} strokeWidth={1.8} class="reveal-icon" />}
        title="Reveal in file browser"
        onMouseDown={stop}
        onClick={(ev) => {
          stop(ev);
          props.onReveal();
        }}
      />
    </td>
  );
  const thumbCell = () => (
    <td class="thumb" classList={{ "thumb-pending": pendingCover() }}>
      <button
        class={props.playing ? "play-btn playing" : "play-btn"}
        disabled={props.trackActionsDisabled}
        title={playbackActionLabel(props.playing, props.playingRequestId)}
        onMouseDown={stop}
        onClick={(ev) => {
          stop(ev);
          if (!props.trackActionsDisabled) props.onTogglePlay();
        }}
      >
        {url() ? (
          <img class="thumb-img" src={url() ?? undefined} alt="" />
        ) : (
          <span class="thumb-img thumb-placeholder">
            <Music size={14} strokeWidth={1.4} />
          </span>
        )}
        <span class="play-overlay">
          {props.playing ? (
            <>
              {/* Shown while playing; swapped for the stop icon on hover
              (see .play-btn.playing:hover in ResultRow.css) so the row
              reads "now playing" at rest and "click to stop" on hover. */}
              <span class="play-overlay-idle">
                {props.playingRequestId == null ? (
                  <span class="spinner" aria-label="Opening audio" />
                ) : (props.dop ?? false) ? (
                  <span class="playback-dsd-badge" title="Original DSD via DoP; no PCM meter">
                    DSD
                  </span>
                ) : (
                  <LiveEqualizerBars requestId={props.playingRequestId} />
                )}
              </span>
              <span class="play-overlay-hover">
                <Square size={13} fill="currentColor" stroke="none" />
              </span>
            </>
          ) : (
            <Play size={13} fill="currentColor" stroke="none" />
          )}
        </span>
      </button>
      <Show when={pendingCover()}>
        <IconButton
          class="thumb-restore"
          icon={<Undo2 size={12} aria-hidden="true" />}
          title="Restore original artwork"
          disabled={props.trackActionsDisabled}
          onMouseDown={stop}
          onClick={(event) => {
            stop(event);
            props.tagEditor?.restoreArtwork(props.file.path);
          }}
        />
      </Show>
    </td>
  );
  const deleteCell = () => (
    <td class="rowdel">
      <IconButton
        icon={<Trash2 size={14} strokeWidth={1.6} />}
        title="Remove this row"
        variant="danger"
        disabled={props.trackActionsDisabled}
        onMouseDown={stop}
        onClick={(ev) => {
          stop(ev);
          props.onDelete();
        }}
      />
    </td>
  );

  return (
    <tr
      data-path={props.file.path}
      aria-rowindex={props.rowIndex}
      class={rowClass(props.selected, props.dragging, props.dropEdge)}
      onClick={props.onRowClick}
      onContextMenu={props.onContextMenu}
      onDblClick={(event) => {
        if (event.button || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)
          return;
        if ((event.target as Element).closest("button, a, input, select, textarea, .drag-handle"))
          return;
        props.onInspect();
      }}
    >
      {dragHandleCell()}
      {revealCell()}
      {props.file.error ? <td class="thumb" /> : thumbCell()}
      <FilenameCell
        file={props.file}
        editing={props.editing}
        canRename={props.canRename}
        busy={props.renameBusy}
        missing={props.missing}
        onCancel={props.onCancelRename}
        onSubmit={props.onSubmitRename}
      />
      <Show when={props.tagEditor} fallback={props.file.error ? (
        props.columns.length > 0 && (
          <td colSpan={props.columns.length} class="c-bad">
            <ResultFilterBadge filter="Error" controls={props.filterControls}>Error</ResultFilterBadge>
            {" "}{props.file.error}
          </td>
        )
      ) : (
        <For each={props.columns}>
          {(col) => <>{col.render(
            props.file,
            props.tag ?? null,
            undefined,
            props.trackActionsDisabled || props.missing ? undefined : props.onInspect,
            props.filterControls,
          )}</>}
        </For>
      )}>
        {(editor) => (
          <For each={props.tagColumns}>
            {(column) => {
              const field = column.field;
              return field ? (
                <TagTableCell
                  column={column}
                  field={field}
                  path={props.file.path}
                  tags={props.tag}
                  available={props.tag != null && !props.trackActionsDisabled && !props.missing}
                  editor={editor()}
                />
              ) : (
                <td class="c-path c-path-full" title={props.file.path}>{props.file.path}</td>
              );
            }}
          </For>
        )}
      </Show>
      {deleteCell()}
    </tr>
  );
}
