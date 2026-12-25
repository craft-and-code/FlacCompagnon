import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
// Cover art at the top of the tag panel: full width in a fixed square frame
// (cropped via `object-fit: cover` when the source isn't square itself — see
// CoverArt.css's `.tag-cover-frame` comment for why fixed-and-square won out
// over showing every cover at its own native ratio), with a banner
// underneath carrying the dimensions/format/size and a picture-type picker — Mac tag
// editors like Meta caption artwork below it rather than above.
//
// A selection whose files don't share one image of the selected type shows
// chevrons to cycle through the distinct ones, auto-advancing every 3s.
import { ChevronLeft, ChevronRight, ImageDown, Music, Trash2, Upload, ZoomIn } from "lucide-solid";
import { PICTURE_TYPE_LABELS, coverDataUrl, pictureTypeLabel } from "../format";
import type { CoverArt as CoverArtData } from "../types";
import "./CoverArt.css";
import { DropHint } from "./DropHint";
import { dropZone } from "./dropZones";
import { IconButton } from "./IconButton";
import { MarqueeText } from "./MarqueeText";
const CAROUSEL_MS = 3000;
/// What the empty box and the drag overlay say. Kept next to each other
/// because they are two halves of one instruction — the first names what the
/// box takes and what dropping it does, the second confirms the release —
/// and the conversion panel's drop zone words its own pair the same way.
const RELEASE_PROMPT = "Release to import";
export interface CoverArtProps {
  covers: CoverArtData[];
  pictureType: string;
  pictureTypes: string[];
  onTypeChange: (pictureType: string) => void;
  canImport: boolean;
  /// Highlighted while a file is being dragged over the box.
  dragOver: boolean;
  /// A dropped image is being read from disk — shows a spinner in place of
  /// the drag-upload icon so the box isn't silently unresponsive in between.
  loading: boolean;
  /// Opens the lightbox on the currently shown cover, but hands over the
  /// whole set and its index — the lightbox has its own chevrons (see
  /// CoverModal) rather than sharing this box's carousel state, since closing
  /// it shouldn't leave this box's mini-carousel wherever the lightbox ended.
  onOpenLightbox: (covers: CoverArtData[], index: number) => void;
  /// Removes pictures of the selected type from every selected file. Absent
  /// in the tag panel's read-only view, which then offers no delete button.
  onDelete?: () => void;
  /// Extracts every distinct picture in `covers`, not just the one currently
  /// shown — a selection whose files don't all share the exact same image
  /// needs all of them written, or clicking through the carousel and
  /// extracting each in turn would silently overwrite the last one with the
  /// next (see extractCoverArt's numbered-filename fix for this).
  onExtract: (covers: CoverArtData[]) => void;
}
function infoLine(cover: CoverArtData, multiple: boolean): string {
  const kb = Math.max(1, Math.round(cover.size_bytes / 1024));
  const kind = cover.mime.replace(/^image\//, "").toUpperCase() || "?";
  return `${cover.width}×${cover.height} · ${kind} · ${kb} KB${multiple ? " · multiple covers" : ""}`;
}
export function CoverArt(props: CoverArtProps) {
  const [index, setIndex] = createSignal(0);
  // Restarted from zero on every manual chevron click, so picking a cover
  // doesn't get immediately undone by the timer firing right after.
  const [timerEpoch, setTimerEpoch] = createSignal(0);
  const multiple = createMemo(() => props.covers.length > 1);
  // The selection changed under us — a stale index would show the wrong cover
  // or none at all.
  createEffect(
    on(
      () => [props.covers],
      () => {
        setIndex(0);
      },
    ),
  );
  createEffect(
    on(
      () => [multiple(), props.covers.length, timerEpoch()],
      () => {
        if (!multiple()) return;
        const id = window.setInterval(
          () => setIndex((i) => (i + 1) % props.covers.length),
          CAROUSEL_MS,
        );
        onCleanup(() => window.clearInterval(id));
      },
    ),
  );
  const step = (delta: number) => {
    setIndex((i) => (i + delta + props.covers.length) % props.covers.length);
    setTimerEpoch((e) => e + 1);
  };
  const cover = createMemo(() => props.covers[index()] ?? null);
  const url = createMemo(() => {
    const picture = cover();
    return picture ? coverDataUrl(picture) : null;
  });
  const details = createMemo(() => {
    const picture = cover();
    return picture ? infoLine(picture, multiple()) : "";
  });
  // No `drag-over` modifier on the frame: the whole drag feedback is the
  // overlay below, which covers it edge to edge (see CoverArt.css).
  // Plain <button>s rather than IconButton: `.icon-btn`'s family is a flat,
  // muted-at-rest control meant for a toolbar or a table row, but these float
  // as a circular, semi-transparent overlay directly on top of the artwork —
  // a different visual language IconButton isn't meant to cover, not a
  // variant it's missing.
  const nav = () =>
    multiple() && (
      <>
        <button
          class="tag-cover-nav tag-cover-prev"
          type="button"
          title="Previous cover"
          onClick={() => step(-1)}
        >
          <ChevronLeft size={16} strokeWidth={2.2} />
        </button>
        <button
          class="tag-cover-nav tag-cover-next"
          type="button"
          title="Next cover"
          onClick={() => step(1)}
        >
          <ChevronRight size={16} strokeWidth={2.2} />
        </button>
      </>
    );
  // The overlay covers the frame edge to edge, but its veil is translucent —
  // artwork is meant to stay visible underneath, which is the point. The empty
  // box's own prompt is not: it would show through the release prompt, two
  // lines of text on top of each other. So the placeholder steps aside while
  // the overlay is up, giving the same one-prompt-at-a-time reading as the
  // conversion panel, which swaps its single hint rather than stacking two.
  const overlay = createMemo(() => props.loading || (props.canImport && props.dragOver));
  const role = () => pictureTypeLabel(props.pictureType).toLowerCase();
  // One shared frame markup for both the "has a cover" and "no cover yet"
  // cases — the drag/loading overlay and the drop-target styling apply to
  // the box itself, not to whatever happens to be inside it.
  return (
    <div class="tag-cover">
      {/* The drop target is this square alone, not the info band below it —
              see dropZones.ts. */}
      <div class="tag-cover-frame sidebar-media-frame" {...dropZone("cover")}>
        {cover() && url() ? (
          <button
            class="tag-cover-preview"
            type="button"
            aria-label="Enlarge cover"
            disabled={overlay()}
            onClick={() => props.onOpenLightbox(props.covers, index())}
          >
            <img class="tag-cover-img" src={url() ?? undefined} alt="" draggable={false} />
            <span class="tag-cover-zoom" aria-hidden="true">
              <ZoomIn size={20} strokeWidth={1.8} />
            </span>
          </button>
        ) : (
          !overlay() && (
            <span class="tag-cover-placeholder">
              <DropHint
                icon={Music}
                label={
                  props.canImport
                    ? `Drop an image to set the ${role()} on the selected tracks`
                    : `No ${role()}`
                }
              />
            </span>
          )
        )}
        {nav()}
        {overlay() && (
          <div class="tag-cover-overlay">
            {props.loading ? (
              <span class="spinner" />
            ) : (
              <DropHint icon={ImageDown} label={RELEASE_PROMPT} tone="over" />
            )}
          </div>
        )}
      </div>
      <div class="tag-cover-info">
        {cover() && url() ? (
          <MarqueeText class="tag-cover-info-text" text={details()} />
        ) : (
          <span class="tag-cover-info-text" />
        )}
        <div class="tag-cover-controls">
          {cover() && url() && (
            <>
              <IconButton
                icon={<Upload size={14} strokeWidth={1.6} />}
                title={
                  multiple()
                    ? `Extract all ${props.covers.length} ${pictureTypeLabel(props.pictureType)} images next to the audio files`
                    : `Extract this ${pictureTypeLabel(props.pictureType)} image next to the audio file`
                }
                onClick={() => props.onExtract(props.covers)}
              />
              {props.onDelete && (
                <IconButton
                  icon={<Trash2 size={14} strokeWidth={1.6} />}
                  title={`Delete ${pictureTypeLabel(props.pictureType)} images`}
                  variant="danger-persistent"
                  onClick={() => props.onDelete?.()}
                />
              )}
            </>
          )}
          <select
            class="tag-cover-role"
            value={props.pictureType}
            title="Select image type"
            aria-label="Image type"
            onInput={(ev) => props.onTypeChange(ev.target.value)}
          >
            {props.pictureTypes.map((value) => (
              <option value={value}>{PICTURE_TYPE_LABELS[value] ?? value}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
