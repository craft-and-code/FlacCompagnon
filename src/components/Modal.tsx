import type { JSX } from "solid-js";
import { Show, createEffect, on, onCleanup } from "solid-js";
// Shared pop-in shell: backdrop, centered panel, close button, Escape.
//
// Every modal in the app has the same three behaviours — click the backdrop to
// dismiss, clicks inside the panel must not bubble to that backdrop, and
// Escape closes it — so they live here once rather than being re-implemented
// (and re-forgotten) per modal.
import { X } from "lucide-solid";
import "./Modal.css";
export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /// Extra class on the inner panel, for per-modal sizing (e.g. "lookup-inner").
  innerClassName?: string;
  /// Heading shown above the content. Omitted for the cover lightbox, which is
  /// just the artwork.
  title?: string;
  children: JSX.Element;
}
export function Modal(props: ModalProps) {
  // Bound only while open, so a closed modal can't swallow an Escape meant for
  // whichever one is actually on screen.
  createEffect(
    on(
      () => [props.open, props.onClose],
      () => {
        if (!props.open) return;
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === "Escape" && !ev.defaultPrevented) props.onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        onCleanup(() => document.removeEventListener("keydown", onKeyDown));
      },
    ),
  );
  return (
    <Show when={props.open}>
      <div class="cover-modal" onClick={props.onClose}>
        <div
          class={
            props.innerClassName ? `cover-modal-inner ${props.innerClassName}` : "cover-modal-inner"
          }
          onClick={(ev) => ev.stopPropagation()}
        >
          <button class="cover-modal-close" title="Close" onClick={props.onClose}>
            <X size={15} strokeWidth={1.8} />
          </button>
          {props.title && <h3 class="modal-title">{props.title}</h3>}
          {props.children}
        </div>
      </div>
    </Show>
  );
}
