import { PANEL_MIN_WIDTH } from "./usePanelWidth";
import "./PanelResizeHandle.css";

/** Keyboard step, the width of one label character pair; Shift moves further. */
const STEP = 16;

/** The draggable right edge of a side panel. Dragging sets the panel's width,
 * the arrow keys nudge it, and a double click goes back to the default. */
export function PanelResizeHandle(props: {
  label: string;
  onResize: (width: number) => void;
  onReset: () => void;
}) {
  let handle!: HTMLDivElement;
  // Measured rather than read from the stored value, so a panel still at its
  // stylesheet default starts the drag from the width it is drawn at.
  const current = () => handle.parentElement?.getBoundingClientRect().width ?? PANEL_MIN_WIDTH;
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = current();
    handle.setPointerCapture(e.pointerId);
    const move = (event: PointerEvent) => props.onResize(startWidth + event.clientX - startX);
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("panel-resizing");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    // Keeps the resize cursor and stops text selection while the pointer
    // runs ahead of the handle; the class is the whole effect.
    document.body.classList.add("panel-resizing");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? STEP * 4 : STEP;
    if (e.key === "ArrowLeft") props.onResize(current() - step);
    else if (e.key === "ArrowRight") props.onResize(current() + step);
    else if (e.key === "Home" || e.key === "Escape") props.onReset();
    else return;
    e.preventDefault();
  };
  return (
    <div
      ref={handle}
      class="panel-resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      title="Drag to resize · double-click for the default width"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDblClick={() => props.onReset()}
      onKeyDown={onKeyDown}
    />
  );
}
