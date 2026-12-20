import { GripVertical } from "lucide-solid";
import { createSignal, For, onCleanup, onMount } from "solid-js";
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH } from "./usePanelWidth";
import "./PanelResizeHandle.css";

const STEP = 16;

export function PanelResizeHandle(props: {
  side: "left" | "right";
  panelId: string;
  label: string;
  disabled?: boolean;
  onResize: (width: number | null) => void;
}) {
  let handle!: HTMLDivElement;
  const direction = () => (props.side === "left" ? 1 : -1);
  const [size, setSize] = createSignal({ width: PANEL_MIN_WIDTH, max: PANEL_MAX_WIDTH });
  const [dragging, setDragging] = createSignal(false);
  let drag: { pointer: number; x: number; width: number; max: number } | undefined;

  const panel = () => document.getElementById(props.panelId);
  const center = () => handle.parentElement?.querySelector<HTMLElement>(".main-col");
  function measure() {
    const width = Math.round(panel()?.getBoundingClientRect().width || PANEL_MIN_WIDTH);
    const middle = center();
    if (!middle) return { width, max: PANEL_MAX_WIDTH };
    const minimum = Number.parseFloat(window.getComputedStyle(middle).minWidth) || 0;
    const available = Math.floor(middle.getBoundingClientRect().width - minimum);
    // The limit comes from the current layout so a drag cannot squeeze the other panel.
    return { width, max: Math.min(PANEL_MAX_WIDTH, width + Math.max(0, available)) };
  }

  onMount(() => {
    const update = () => setSize(measure());
    update();
    const observer = new ResizeObserver(update);
    for (const element of [panel(), center()]) {
      if (element) observer.observe(element);
    }
    onCleanup(() => observer.disconnect());
  });

  function resize(width: number, max: number) {
    props.onResize(Math.max(PANEL_MIN_WIDTH, Math.min(max, width)));
  }

  function start(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || props.disabled) return;
    const { width, max } = measure();
    drag = { pointer: event.pointerId, x: event.clientX, width, max };
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    setDragging(true);
    event.preventDefault();
  }

  function move(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId || props.disabled) return;
    resize(drag.width + direction() * (event.clientX - drag.x), drag.max);
  }

  function end(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    drag = undefined;
    setDragging(false);
  }

  function reset() {
    if (!props.disabled) props.onResize(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (props.disabled) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const { width, max } = measure();
      const offset = (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? STEP * 4 : STEP);
      resize(width + direction() * offset, max);
    } else if (event.key === "Home" || event.key === "Enter") {
      reset();
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <div
      ref={handle}
      class="panel-resize-handle"
      data-dragging={dragging()}
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-controls={props.panelId}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={size().max}
      aria-valuenow={size().width}
      aria-valuetext={`${size().width} pixels`}
      aria-disabled={props.disabled || undefined}
      title="Drag to resize · double-click for the default width"
      tabIndex={props.disabled ? -1 : 0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDblClick={reset}
      onKeyDown={onKeyDown}
    >
      <For each={[1, 2, 3]}>
        {() => (
          // Crop the icon to three 7-unit rows so the dots stay evenly spaced across icons.
          <GripVertical
            size={11}
            height={11 * (21 / 24)}
            viewBox="0 1.5 24 21"
            strokeWidth={1.6}
            aria-hidden="true"
          />
        )}
      </For>
    </div>
  );
}
