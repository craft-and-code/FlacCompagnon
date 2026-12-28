import { Button, IconButton } from "@phemios/ui";
import { ChevronLeft, ChevronRight, Images, X } from "lucide-solid";
import {
  createResource,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  Show,
  Suspense,
} from "solid-js";
import * as api from "../api";
import type { SavedInspectionImages } from "../types";
import { SavedImage } from "./SavedView";
import { prefix, readAssociatedImage, type Version } from "./versions";
import "./SavedTrackImages.css";

type Track = { path: string; file_name: string };
type GalleryImage = Version & { folder: string };
const steps = [
  { offset: -1, label: "Previous saved image", position: "previous", Icon: ChevronLeft },
  { offset: 1, label: "Next saved image", position: "next", Icon: ChevronRight },
] as const;
type ImageStep = (typeof steps)[number]["offset"];

export function SavedTrackImages(props: { track: Track; revision: number }) {
  const [expanded, setExpanded] = createSignal(false);
  const [catalogue] = createResource(
    () => props.revision,
    () =>
      api
        .inspectionSavedImages(props.track.path, prefix(props.track.file_name))
        .catch(() => undefined),
  );
  const imageBlockId = createUniqueId();
  return (
    <Suspense>
      <Show when={catalogue()?.images.length}>
        {(count) => (
          <section class="saved-track-images" aria-label="Saved images for this track">
            <Button
              icon={<Images />}
              aria-expanded={expanded()}
              aria-controls={imageBlockId}
              onClick={() => setExpanded(!expanded())}
            >
              Saved images ({count()})
            </Button>
            <div id={imageBlockId} hidden={!expanded()}>
              <Show when={expanded() && catalogue()} keyed>
                {(items) => <ImageGrid track={props.track} items={items} />}
              </Show>
            </div>
          </section>
        )}
      </Show>
    </Suspense>
  );
}

function ImageGrid(props: { track: Track; items: SavedInspectionImages }) {
  let closed = false;
  onCleanup(() => {
    closed = true;
  });
  const [images] = createResource(async () => {
    const { path, file_name } = props.track;
    const stem = prefix(file_name);
    const { images, digest, batchName } = props.items;
    const loaded: GalleryImage[] = [];
    for (const candidate of images) {
      if (closed) break;
      try {
        const bytes = await api.inspectionSavedImage(path, stem, candidate);
        const file = new File([bytes], candidate.name, { type: "image/png" });
        const version = await readAssociatedImage(file, batchName, digest);
        if (version) loaded.push({ ...version, folder: candidate.folder });
      } catch {
        // A missing file should not hide the rest of the gallery.
      }
    }
    return loaded;
  });
  const [index, setIndex] = createSignal<number>();
  const selected = () => {
    const current = index();
    return current === undefined ? undefined : images()?.[current];
  };
  const positionLabel = () => {
    const current = index();
    if (current === undefined) return;
    const total = images()?.length ?? 0;
    if (total > 1) return `${current + 1} / ${total}`;
  };
  const [failed, setFailed] = createSignal(false);
  const [pointerFocus, setPointerFocus] = createSignal(false);
  let dialog!: HTMLDialogElement;
  let closeButton!: HTMLButtonElement;
  const titleId = createUniqueId();
  function show(next: number) {
    setFailed(false);
    setIndex(next);
  }
  function open(next: number, event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    show(next);
    setPointerFocus(event.detail > 0);
    // Safari can activate a button without focusing it. Give the dialog a return target.
    event.currentTarget.focus({ preventScroll: true });
    dialog.showModal();
  }
  function target(offset: ImageStep) {
    const current = index();
    if (current === undefined) return;
    const next = current + offset;
    if (images()?.[next]) return next;
  }
  function move(offset: ImageStep) {
    const next = target(offset);
    if (next === undefined) return;
    // At an endpoint the pressed arrow disappears, so keep focus inside the dialog.
    if (
      !images()?.[next + offset] &&
      document.activeElement?.getAttribute("data-image-step") === String(offset)
    )
      closeButton.focus({ preventScroll: true });
    show(next);
  }
  return (
    <div data-pointer-focus={pointerFocus() || undefined} on:keydown={() => setPointerFocus(false)}>
      <Suspense fallback={<p role="status">Loading saved images…</p>}>
        <Show when={images()}>
          {(loaded) => (
            <>
              <Show when={loaded().length < props.items.images.length}>
                <p role="status">
                  Some saved images could not be opened or verified for this track.
                </p>
              </Show>
              <div class="saved-track-grid">
                <For each={loaded()}>
                  {(image, position) => (
                    <Button
                      class="saved-track-thumbnail"
                      title={image.folder + "/" + image.name}
                      onClick={(event) => open(position(), event)}
                    >
                      <SavedImage version={image} alt="" lazy />
                      <span>{image.name}</span>
                    </Button>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </Suspense>
      <dialog
        ref={dialog}
        class="saved-track-lightbox"
        aria-labelledby={titleId}
        onClose={() => setIndex(undefined)}
        on:pointerdown={() => setPointerFocus(true)}
        on:keydown={(event) => {
          // Keep the native dialog's Escape handling ahead of the inspector's document listener.
          if (event.key === "Escape") {
            event.stopPropagation();
          } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            event.stopPropagation();
            setPointerFocus(false);
            move(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        <div class="saved-track-lightbox-heading">
          <div class="saved-track-lightbox-title" aria-live="polite" aria-atomic="true">
            <h1 id={titleId}>{selected()?.name}</h1>
            <Show when={positionLabel()}>
              {(position) => <span class="saved-track-lightbox-position">{position()}</span>}
            </Show>
          </div>
          <IconButton
            ref={closeButton}
            icon={<X size={18} />}
            label="Close saved image"
            autofocus
            onClick={() => dialog.close()}
          />
        </div>
        <div class="saved-track-lightbox-content">
          <div class="saved-track-lightbox-media">
            <Show when={selected()} keyed>
              {(image) => (
                <Show when={!failed()} fallback={<p role="status">Could not display this PNG.</p>}>
                  <SavedImage version={image} onError={() => setFailed(true)} />
                </Show>
              )}
            </Show>
          </div>
          <For each={steps}>
            {(step) => (
              <Show when={target(step.offset) !== undefined}>
                <IconButton
                  class={`saved-track-step saved-track-step-${step.position}`}
                  data-image-step={step.offset}
                  icon={<step.Icon size={18} />}
                  label={step.label}
                  onClick={() => move(step.offset)}
                />
              </Show>
            )}
          </For>
        </div>
      </dialog>
    </div>
  );
}
