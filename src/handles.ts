import { onCleanup } from "solid-js";

/** Explicit imperative surface for native events arriving outside the UI tree. */
export interface MutableRef<T> {
  current: T;
}

/** Retire only the handle installed by this component, preserving a successor. */
export function bindHandle<T>(ref: MutableRef<T | null> | undefined, handle: T): void {
  if (!ref) return;
  ref.current = handle;
  onCleanup(() => {
    if (ref.current === handle) ref.current = null;
  });
}
