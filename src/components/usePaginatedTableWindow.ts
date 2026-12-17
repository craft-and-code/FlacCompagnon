import { createEffect, createMemo, on, onCleanup, type Accessor } from "solid-js";
import { bindHandle, type MutableRef } from "../handles";
import type { FileAnalysis } from "../types";
import { RESULTS_PAGE_SIZE, useResultsPage } from "./useResultsPage";
import { useTableWindow, type TableScrollHandle } from "./useTableWindow";

export function usePaginatedTableWindow(
  files: Accessor<FileAnalysis[]>,
  resetKey: Accessor<string>,
  editingPath: Accessor<string | null>,
  tableRef: MutableRef<HTMLTableElement | null>,
  scrollRef?: MutableRef<TableScrollHandle | null>,
  onRenderedPaths?: (paths: string[]) => void,
) {
  const pages = useResultsPage(files, resetKey);
  const paths = createMemo(() => pages.rows().map((file) => file.path));
  const pageScroll: MutableRef<TableScrollHandle | null> = { current: null };
  const window = useTableWindow(
    paths,
    () => JSON.stringify([resetKey(), pages.index()]),
    editingPath,
    () => tableRef,
    () => pageScroll,
  );
  if (onRenderedPaths) {
    createEffect(on(() => window.indices.map((index) => paths()[index]), onRenderedPaths));
    onCleanup(() => onRenderedPaths([]));
  }
  bindHandle(scrollRef, {
    scrollToPath(path) {
      if (paths().includes(path)) {
        pageScroll.current?.scrollToPath(path);
        return;
      }
      const index = files().findIndex((file) => file.path === path);
      if (index < 0) return;
      pages.select(Math.floor(index / RESULTS_PAGE_SIZE));
      // Let the new page reset its scroll geometry before revealing the row.
      queueMicrotask(() => pageScroll.current?.scrollToPath(path));
    },
  });
  return { pages, window };
}
