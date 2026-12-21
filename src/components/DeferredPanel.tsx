import { Suspense, type JSX } from "solid-js";

export function DeferredPanel(props: { children: JSX.Element }) {
  return <Suspense fallback={<div role="status">Loading…</div>}>{props.children}</Suspense>;
}
