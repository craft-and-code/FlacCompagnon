import { startDrag } from "@crabnebula/tauri-plugin-drag";
// Dragging rows out of the window hands the files to the system, so they can
// be dropped on Finder, a tag editor or any app that accepts files. The webview
// can't start an OS drag itself (Tauri's native file drop disables HTML5 drag
// and drop, see useRowDrag.ts), so the table keeps its own mouse-driven
// reordering and switches to a native drag only once the pointer leaves the
// window. Always a copy: the originals never move.

/// True once the pointer is at or past the window's edge, where an internal
/// reorder turns into a drag out to other apps.
export function leftWindow(x: number, y: number, width: number, height: number) {
  return x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1;
}

/// What the drag image says: the file name for one file, a count otherwise.
export function dragLabel(paths: string[]) {
  if (paths.length !== 1) return `${paths.length} files`;
  return paths[0].split(/[\\/]/).pop() ?? paths[0];
}

// The plugin requires an image. When a canvas is unavailable, a transparent
// pixel keeps the drag working without a preview.
const BLANK_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function dragImage(label: string) {
  try {
    const scale = 2;
    const font = `500 ${12 * scale}px -apple-system, BlinkMacSystemFont, sans-serif`;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return BLANK_PNG;
    ctx.font = font;
    const text = label.length > 48 ? `${label.slice(0, 47)}…` : label;
    const width = Math.ceil(ctx.measureText(text).width) + 20 * scale;
    canvas.width = width;
    canvas.height = 24 * scale;
    ctx.font = font;
    ctx.fillStyle = "rgba(40, 44, 52, 0.92)";
    ctx.beginPath();
    ctx.roundRect(0, 0, width, canvas.height, 6 * scale);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 10 * scale, canvas.height / 2);
    const url = canvas.toDataURL("image/png");
    return url.startsWith("data:image/png;base64,") ? url : BLANK_PNG;
  } catch {
    return BLANK_PNG;
  }
}

/// Starts the native drag. Resolves once the drag ends, dropped or not.
export function dragFilesOut(paths: string[]) {
  return startDrag({ item: paths, icon: dragImage(dragLabel(paths)), mode: "copy" });
}
