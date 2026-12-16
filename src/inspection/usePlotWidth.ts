import { createSignal, onCleanup, onMount } from "solid-js";

/** A height-only resize also changes which FFT bins map to each row. */
export function usePlotWidth(element: () => HTMLCanvasElement) {
  const [width, resize] = createSignal(0, { equals: false });
  onMount(() => {
    const canvas = element();
    const observer = new ResizeObserver(() => resize(canvas.clientHeight ? canvas.clientWidth : 0));
    observer.observe(canvas);
    onCleanup(() => observer.disconnect());
  });
  return width;
}
