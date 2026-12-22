import { createEffect, createSignal, on, onCleanup } from "solid-js";
import type { MutableRef } from "../handles";
// Manual row reordering.
//
// Tauri's native OS file-drop needs `dragDropEnabled: true`, which disables
// the browser's own HTML5 drag-and-drop inside the webview (dragstart/dragover
// /drop never fire). Since dropping folders onto the window is the app's main
// entry point, reordering is done with plain mouse events instead, which don't
// go through Tauri's interception at all.
//
// What the table renders — which rows are being dragged, where the insertion
// marker sits — is Solid state. Only two things stay imperative, because they
// are geometry rather than state: hit-testing the pointer, and the floating
// ghost, which is cloned from the live rows so it keeps their exact column
// widths without this hook having to know anything about the columns.
import { draggedPaths, reorderPaths, type RowDropTarget } from "./rowReorder";
import { leftWindow } from "./dragOut";
const DRAG_THRESHOLD_PX = 4;
// Beyond this many rows the ghost summarizes the rest as "+N", so a large
// selection's ghost doesn't become a full-height copy of the table.
const GHOST_STACK_CAP = 8;
export type DropTarget = RowDropTarget;
export interface RowDragState {
  /// Rows being moved, in display order. Empty when no drag is in progress.
  paths: string[];
  /// True once the pointer has moved past the click threshold — before that
  /// it's still potentially a plain click.
  active: boolean;
  dropTarget: DropTarget | null;
}
const IDLE: RowDragState = { paths: [], active: false, dropTarget: null };
export interface UseRowDragArgs {
  tableRef: MutableRef<HTMLTableElement | null>;
  /// Current display order — read at drag start and used to compute the new one.
  orderedPaths: string[];
  selectedPaths: string[];
  onReorder?: (order: string[]) => void;
  /// The pointer left the window mid-drag: the rows go to other apps as files
  /// instead of being reordered.
  onDragOut?: (paths: string[]) => void;
}
export function useRowDrag(props: UseRowDragArgs) {
  const [state, setState] = createSignal<RowDragState>(IDLE);
  // Everything the move/up handlers need without re-subscribing on each render.
  const session = { current: null } as {
    current:
      | ({
          paths: string[];
          members: Set<string>;
          startX: number;
          startY: number;
          primary: string;
          active: boolean;
          ghost: HTMLElement | null;
          offsetX: number;
          offsetY: number;
          dropTarget: DropTarget | null;
          order: string[];
        } | null)
      | null;
  };
  // Set when a real drag just ended, so the click that follows the mouseup
  // doesn't also change the selection.
  const suppressClick = { current: false };
  const finish = () => {
    const current = session.current;
    session.current = null;
    if (current) {
      current.ghost?.remove();
      setState(IDLE);
    }
    return current;
  };
  const buildGhost = (paths: string[], primary: string, rawOffsetX: number, rawOffsetY: number) => {
    const table = props.tableRef.current;
    if (!table) return null;
    const rowByPath = new Map<string, HTMLTableRowElement>();
    for (const row of table.tBodies[0]?.rows ?? []) {
      const p = row.getAttribute("data-path");
      if (p) rowByPath.set(p, row);
    }
    // Offscreen selections still move, but have no DOM row to clone. Keep
    // the grabbed row in the ghost and summarize all omitted selections.
    let shown = paths.filter((path) => rowByPath.has(path));
    if (shown.length > GHOST_STACK_CAP) {
      const idx = shown.indexOf(primary);
      const start = Math.max(0, Math.min(idx, shown.length - GHOST_STACK_CAP));
      shown = shown.slice(start, start + GHOST_STACK_CAP);
    }
    const extra = paths.length - shown.length;
    const primaryRow = rowByPath.get(primary);
    const rect = primaryRow?.getBoundingClientRect();
    const rowHeight = rect?.height ?? 0;
    const wrapper = document.createElement("div");
    wrapper.className = "row-drag-ghost";
    if (rect) wrapper.style.width = `${rect.width}px`;
    const ghostTable = document.createElement("table");
    const tbody = document.createElement("tbody");
    for (const p of shown) {
      const row = rowByPath.get(p);
      if (!row) continue;
      const clone = row.cloneNode(true) as HTMLTableRowElement;
      clone.classList.remove("dragging", "selected", "drop-before", "drop-after");
      for (let i = 0; i < clone.cells.length && i < row.cells.length; i++) {
        clone.cells[i].style.width = `${row.cells[i].getBoundingClientRect().width}px`;
      }
      tbody.appendChild(clone);
    }
    ghostTable.appendChild(tbody);
    wrapper.appendChild(ghostTable);
    if (extra > 0) {
      const more = document.createElement("div");
      more.className = "row-drag-more";
      more.textContent = `+${extra}`;
      wrapper.appendChild(more);
    }
    document.body.appendChild(wrapper);
    // The cursor grabbed the primary row, which may sit partway down the
    // stack — offset by its index so that row, not the top of the stack,
    // stays under the pointer.
    const indexInShown = Math.max(0, shown.indexOf(primary));
    return {
      get el() {
        return wrapper;
      },
      get offsetX() {
        return rawOffsetX;
      },
      get offsetY() {
        return rawOffsetY + indexInShown * rowHeight;
      },
    };
  };
  createEffect(
    on(
      () => [buildGhost, props.onReorder, props.onDragOut, props.tableRef],
      () => {
        const cancelDrag = () => {
          // The drag may lose its final mouse event when focus leaves the window.
          // Suppression belongs to that gesture.
          finish();
          suppressClick.current = false;
        };
        const onMove = (ev: MouseEvent) => {
          const s = session.current;
          if (!s) return;
          if (
            !s.active &&
            Math.hypot(ev.clientX - s.startX, ev.clientY - s.startY) < DRAG_THRESHOLD_PX
          ) return;
          const dragOut = props.onDragOut;
          if (dragOut && leftWindow(ev.clientX, ev.clientY, window.innerWidth, window.innerHeight)) {
            finish();
            suppressClick.current = true;
            dragOut(s.paths);
            return;
          }
          if (!s.active) {
            s.active = true;
            const table = props.tableRef.current;
            const primaryRow = table?.querySelector<HTMLTableRowElement>(
              `tr[data-path="${CSS.escape(s.primary)}"]`,
            );
            const rect = primaryRow?.getBoundingClientRect();
            const built = buildGhost(
              s.paths,
              s.primary,
              s.startX - (rect?.left ?? s.startX),
              s.startY - (rect?.top ?? s.startY),
            );
            if (built) {
              s.ghost = built.el;
              s.offsetX = built.offsetX;
              s.offsetY = built.offsetY;
            }
            setState({ paths: s.paths, active: true, dropTarget: null });
          }
          if (s.ghost) {
            s.ghost.style.left = `${ev.clientX - s.offsetX}px`;
            s.ghost.style.top = `${ev.clientY - s.offsetY}px`;
          }
          if (!props.onReorder) return;
          const hovered = (
            document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
          )?.closest<HTMLTableRowElement>("tr[data-path]");
          const path = hovered?.getAttribute("data-path");
          let next: DropTarget | null = null;
          if (hovered && path && !s.members.has(path)) {
            const r = hovered.getBoundingClientRect();
            next = { path, before: ev.clientY < r.top + r.height / 2 };
          }
          // Only re-render when the marker actually moves to a different edge.
          if (next?.path !== s.dropTarget?.path || next?.before !== s.dropTarget?.before) {
            s.dropTarget = next;
            setState({ paths: s.paths, active: true, dropTarget: next });
          }
        };
        const onUp = () => {
          const s = finish();
          if (!s?.active) return; // no real movement — a plain click
          suppressClick.current = true;
          const target = s.dropTarget;
          if (!target) return;
          // Pull every dragged row out first, then reinsert them as one contiguous
          // block at the drop point — this keeps their relative order even when
          // the group wasn't contiguous to begin with.
          const reordered = reorderPaths(s.order, s.paths, target);
          if (reordered) props.onReorder?.(reordered);
        };
        document.addEventListener("mousedown", cancelDrag, true);
        window.addEventListener("blur", cancelDrag);
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
        onCleanup(() => {
          document.removeEventListener("mousedown", cancelDrag, true);
          window.removeEventListener("blur", cancelDrag);
          document.removeEventListener("mousemove", onMove);
          document.removeEventListener("mouseup", onUp);
          finish();
        });
      },
    ),
  );
  const onRowMouseDown = (path: string, ev: MouseEvent) => {
    // Left button only. A right-click's mouseup can be swallowed once the
    // native context menu takes over the event loop, which used to leave the
    // drag stuck active with its ghost row still on screen.
    if (ev.button !== 0 || (!props.onReorder && !props.onDragOut)) return;
    // A selected row takes the whole selection in table order.
    const order = props.orderedPaths;
    const paths = draggedPaths(order, props.selectedPaths, path);
    // Belt-and-braces against text selection on top of the CSS
    // `user-select: none` — WKWebView doesn't always honor it once a mouse
    // drag is under way.
    ev.preventDefault();
    session.current = {
      paths,
      members: new Set(paths),
      startX: ev.clientX,
      startY: ev.clientY,
      primary: path,
      active: false,
      ghost: null,
      offsetX: 0,
      offsetY: 0,
      dropTarget: null,
      order,
    };
  };
  /// True when the click that just fired was the tail end of a real drag and
  /// so shouldn't also change the selection. Clears the flag either way.
  const consumeClickSuppression = () => {
    const v = suppressClick.current;
    suppressClick.current = false;
    return v;
  };
  return {
    get dragState() {
      return state();
    },
    onRowMouseDown,
    consumeClickSuppression,
  };
}
