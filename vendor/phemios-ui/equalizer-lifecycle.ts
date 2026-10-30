import { createEffect, createMemo, on } from "solid-js";
/** Observe context values, rather than incidental reads inside a merged reactive prop. */
export function watchEqualizerValues(reads: (() => unknown)[], retire: () => void) {
  const values = reads.map((read) => createMemo(read));
  createEffect(on(values, () => retire(), { defer: true }));
}
