import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { RowMenu } from "../src/components/RowMenu";

/** Mounts the row menu with two enabled items and one disabled, recording runs. */
export function mountRowMenu(root: HTMLElement, runs: string[]) {
  const [at, setAt] = createSignal<{ x: number; y: number } | null>({ x: 10, y: 10 });
  const dispose = render(
    () => (
      <RowMenu
        at={at()}
        title="2 files selected"
        items={[
          { label: "Show in Finder", shortcut: "⇧⌘R", run: () => runs.push("reveal") },
          { label: "Copy Paths", separated: true, run: () => runs.push("copy") },
          { label: "Rename…", disabled: true, run: () => runs.push("rename") },
        ]}
        onClose={() => setAt(null)}
      />
    ),
    root,
  );
  return { dispose, open: () => setAt({ x: 10, y: 10 }) };
}
