/** Pixel geometry only; Aède supplies normalized parameter positions and all DSP values. */
export const equalizerPlot = { left: 30, top: 30, width: 740, height: 160 };
export const plotPosition = (x: number, y: number) => ({
  x: equalizerPlot.left + x * equalizerPlot.width,
  y: equalizerPlot.top + y * equalizerPlot.height,
});
export function pointerPosition(target: SVGCircleElement, clientX: number, clientY: number) {
  const matrix = target.ownerSVGElement?.getScreenCTM();
  if (!matrix) return null;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return {
    x: (point.x - equalizerPlot.left) / equalizerPlot.width,
    y: (point.y - equalizerPlot.top) / equalizerPlot.height,
  };
}
