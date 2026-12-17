import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import type { FileAnalysis } from "../types";

export const RESULTS_PAGE_SIZE = 200;

/** Slice the displayed view while selection, playback and export keep their full lists. */
export function useResultsPage(files: Accessor<FileAnalysis[]>, resetKey: Accessor<string>) {
  const [request, setRequest] = createSignal({ key: resetKey(), index: 0 });
  const count = createMemo(() => Math.max(1, Math.ceil(files().length / RESULTS_PAGE_SIZE)));
  const index = createMemo(() =>
    request().key === resetKey() ? Math.min(request().index, count() - 1) : 0,
  );
  const offset = () => index() * RESULTS_PAGE_SIZE;
  const rows = createMemo(() =>
    count() === 1 ? files() : files().slice(offset(), offset() + RESULTS_PAGE_SIZE),
  );
  createEffect(() => {
    const key = resetKey();
    const selected = index();
    if (request().key !== key || request().index !== selected) setRequest({ key, index: selected });
  });
  return {
    count,
    index,
    offset,
    rows,
    select(next: number) {
      if (!Number.isInteger(next)) return;
      setRequest({ key: resetKey(), index: Math.max(0, Math.min(next, count() - 1)) });
    },
  };
}
