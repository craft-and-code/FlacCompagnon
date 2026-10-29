import type { JSX } from "solid-js";
import { Suspense } from "solid-js";
export function DeferredPanel(props: { children: JSX.Element }) {
  return (
    <Suspense
      fallback={
        <div role="status">
          <span class="spinner" /> Loading…
        </div>
      }
    >
      {props.children}
    </Suspense>
  );
}
