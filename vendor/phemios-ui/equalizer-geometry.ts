/** Pixel geometry only; Aède supplies normalized parameter positions and all DSP values. */
export const equalizerPlot = { left: 30, top: 30, width: 740, height: 160 };
export const plotPosition = (x: number, y: number) => ({
  x: equalizerPlot.left + x * equalizerPlot.width,
  y: equalizerPlot.top + y * equalizerPlot.height,
});
export function pointerPosition(
  target: SVGCircleElement | SVGSVGElement,
  clientX: number,
  clientY: number,
) {
  const matrix = (target.ownerSVGElement ?? (target as SVGSVGElement)).getScreenCTM();
  if (!matrix) return null;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  return {
    x: (point.x - equalizerPlot.left) / equalizerPlot.width,
    y: (point.y - equalizerPlot.top) / equalizerPlot.height,
  };
}

/** Capture normalized plot geometry for one drag; never convert frequency or gain. */
export class PointDrag {
  private movedX = false;
  private movedY = false;
  constructor(
    private handle: { x: number; y: number; move_x: boolean; move_y: boolean },
    private start: { x: number; y: number },
  ) {}
  position(point: { x: number; y: number }): { x?: number; y?: number } {
    const dx = point.x - this.start.x,
      dy = point.y - this.start.y;
    // Once touched, an axis must also be sent when it returns to its origin.
    this.movedX ||= this.handle.move_x && Math.abs(dx) > 1e-9;
    this.movedY ||= this.handle.move_y && Math.abs(dy) > 1e-9;
    return {
      ...(this.movedX ? { x: this.handle.x + dx } : {}),
      ...(this.movedY ? { y: this.handle.y + dy } : {}),
    };
  }
}
