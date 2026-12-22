import { Accessor, batch, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import type { MutableRef } from "../handles";
import { bindHandle } from "../handles";
import { nearestRowScroll, rowOffsets, tableWindow, windowIndices } from "./tableWindow";
export interface TableScrollHandle {
  scrollToPath: (path: string) => void;
}
/// Only the viewport's rows enter Solid/the DOM. The data remains complete in
/// the owner, including offscreen selections and playback/export ordering.
export function useTableWindow(
  paths: Accessor<string[]>,
  resetKey: Accessor<string>,
  editingPath: Accessor<string | null>,
  tableRef: Accessor<MutableRef<HTMLTableElement | null>>,
  scrollRef: Accessor<MutableRef<TableScrollHandle | null> | undefined>,
) {
  const viewportRef = { current: null } as {
    current: HTMLDivElement | null;
  };
  const heights = { current: new Map<string, number>() };
  const [requestedPath, setRequestedPath] = createSignal<string | null>(null);
  const [revision, setRevision] = createSignal(0);
  const [viewport, setViewport] = createSignal({ key: resetKey(), top: 0, height: 600 });
  const offsets = createMemo(() => {
    revision();
    return rowOffsets(paths(), heights.current);
  });
  // Apply a new filter and its scroll position in the same paint, never a
  // frame showing the new shorter list at the old (possibly huge) offset.
  const range = createMemo(() =>
    tableWindow(offsets(), viewport().key === resetKey() ? viewport().top : 0, viewport().height),
  );
  const first = createMemo(() => range().start);
  const end = createMemo(() => range().end);
  const indices = createMemo(() =>
    windowIndices(first(), end(), editingPath() ? paths().indexOf(editingPath() ?? "") : -1),
  );
  const readViewport = () => {
    const el = viewportRef.current;
    if (!el) return;
    const key = resetKey();
    const top = el.scrollTop;
    const height = Math.max(1, el.clientHeight - (tableRef().current?.tHead?.offsetHeight ?? 0));
    setViewport((prev) =>
      prev.key === key && prev.top === top && prev.height === height ? prev : { key, top, height },
    );
  };
  // The range's clamped offset is for choosing rows. Writing it back while
  // WebKit reports elastic scrolling interrupts the native wheel gesture.
  createEffect(
    on(resetKey, (_key, previous) => {
      const el = viewportRef.current;
      if (!el) return;
      if (previous !== undefined) {
        setRequestedPath(null);
        if (el.scrollTop !== 0) el.scrollTop = 0;
      }
      readViewport();
    }),
  );
  createEffect(
    on([paths, indices, revision, requestedPath], ([currentPaths, , , requested]) => {
      const el = viewportRef.current;
      const table = tableRef().current;
      if (!el || !table) return;
      const measure = () => {
        let changed = false;
        for (const row of table.tBodies[0]?.rows ?? []) {
          const path = row.dataset.path;
          const height = row.getBoundingClientRect().height;
          if (path && height > 0 && heights.current.get(path) !== height) {
            heights.current.set(path, height);
            changed = true;
          }
        }
        if (changed) setRevision((value) => value + 1);
        return changed;
      };
      const changed = measure();
      // The first jump uses estimates for unseen rows. Once mounted, finish
      // against actual heights so a wrapped keyboard target is fully visible.
      if (!changed && requested) {
        const index = currentPaths.indexOf(requested);
        setRequestedPath(null);
        if (index >= 0) {
          const top = nearestRowScroll(
            offsets()[index],
            offsets()[index + 1],
            el.scrollTop,
            viewport().height,
          );
          if (top !== el.scrollTop) el.scrollTop = top;
        }
        readViewport();
      }
      const observer = new ResizeObserver(() => {
        readViewport();
        measure();
      });
      observer.observe(el);
      for (const row of table.tBodies[0]?.rows ?? []) if (row.dataset.path) observer.observe(row);
      onCleanup(() => observer.disconnect());
    }),
  );
  bindHandle(
    scrollRef(),
    (() => ({
      scrollToPath(path: string) {
        const el = viewportRef.current;
        const index = paths().indexOf(path);
        if (!el || index < 0) return;
        const top = nearestRowScroll(
          offsets()[index],
          offsets()[index + 1],
          el.scrollTop,
          viewport().height,
        );
        batch(() => {
          if (top !== el.scrollTop) {
            setRequestedPath(path);
            el.scrollTop = top;
          } else {
            setRequestedPath(null);
          }
          readViewport();
        });
      },
    }))(),
  );
  return {
    viewportRef,
    get onScroll() {
      return readViewport;
    },
    get indices() {
      return indices();
    },
    get offsets() {
      return offsets();
    },
  };
}
