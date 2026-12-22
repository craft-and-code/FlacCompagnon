import { createEffect, createMemo, on, onCleanup } from "solid-js";
// Cover lightbox: the tag panel's artwork at full size, with its dimensions,
// format, weight and picture role underneath.
//
// When the selection has more than one distinct cover, chevrons sit outside
// the image to step through them — unlike the tag panel's own carousel
// (CoverArt.tsx), whose chevrons overlay the artwork because that box has no
// room to spare. The lightbox is full-screen, so there's space to keep them
// off the image entirely. `.cover-modal-body` wraps *only* the image and
// shrinks to its size, with the chevrons absolutely positioned outside it —
// that keeps `.cover-modal-inner`'s own bounding box equal to the image
// alone, which is what `.cover-modal-close` (Modal.tsx) positions itself
// against; a flex row of [chevron, image, chevron] would have widened that
// box and pushed the close button out past the chevron instead of hugging
// the image's corner.
import { ChevronLeft, ChevronRight } from "lucide-solid";
import { coverDataUrl, pictureTypeLabel } from "../format";
import type { CoverArt } from "../types";
import "./CoverModal.css";
import { Modal } from "./Modal";
export interface CoverModalProps {
  /// The full set the current selection's cover came from; empty closes the
  /// lightbox. `index` is which one is shown.
  covers: CoverArt[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
}
function caption(cover: CoverArt): string {
  const kb = Math.max(1, Math.round(cover.size_bytes / 1024));
  const kind = cover.mime.replace(/^image\//, "").toUpperCase() || "?";
  return `${cover.width}×${cover.height} · ${kind} · ${kb} KB · ${pictureTypeLabel(cover.picture_type)}`;
}
export function CoverModal(props: CoverModalProps) {
  const cover = createMemo(() => props.covers[props.index] ?? null);
  const url = createMemo(() => {
    const picture = cover();
    return picture ? coverDataUrl(picture) : null;
  });
  const details = createMemo(() => {
    const picture = cover();
    return picture ? caption(picture) : "";
  });
  const multiple = createMemo(() => props.covers.length > 1);
  const open = createMemo(() => cover() != null && url() != null);
  // Left/right cycle covers the same way the on-canvas chevrons do; bound
  // only while the lightbox is actually open and there's more than one
  // cover, same guard `Modal`'s own Escape handler uses for the same reason
  // (a closed/absent lightbox shouldn't swallow arrow keys meant for
  // anything else on screen, e.g. the results table).
  createEffect(
    on(
      () => [open(), multiple(), props.index, props.covers.length, props.onNavigate],
      () => {
        if (!open() || !multiple()) return;
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === "ArrowLeft")
            props.onNavigate((props.index - 1 + props.covers.length) % props.covers.length);
          else if (ev.key === "ArrowRight")
            props.onNavigate((props.index + 1) % props.covers.length);
        };
        document.addEventListener("keydown", onKeyDown);
        onCleanup(() => document.removeEventListener("keydown", onKeyDown));
      },
    ),
  );
  return (
    <Modal open={open()} onClose={props.onClose}>
      {cover() && url() && (
        <>
          <div class="cover-modal-body">
            <img class="cover-modal-img" src={url() ?? undefined} alt="" />
            {multiple() && (
              <>
                <button
                  class="cover-modal-nav cover-modal-prev"
                  type="button"
                  title="Previous cover"
                  onClick={() =>
                    props.onNavigate((props.index - 1 + props.covers.length) % props.covers.length)
                  }
                >
                  <ChevronLeft size={20} strokeWidth={2} />
                </button>
                <button
                  class="cover-modal-nav cover-modal-next"
                  type="button"
                  title="Next cover"
                  onClick={() => props.onNavigate((props.index + 1) % props.covers.length)}
                >
                  <ChevronRight size={20} strokeWidth={2} />
                </button>
              </>
            )}
          </div>
          <p class="cover-modal-info">
            {details()}
            {multiple() ? ` · ${props.index + 1}/${props.covers.length}` : ""}
          </p>
        </>
      )}
    </Modal>
  );
}
