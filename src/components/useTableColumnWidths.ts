import { Accessor, createEffect, createMemo, createSignal, on } from "solid-js";
import type { MutableRef } from "../handles";
/// Capture the table's natural widths once a result set is rendered.
///
/// The virtual window deliberately replaces offscreen rows with spacers. Letting
/// table auto-layout keep measuring those replacement rows makes a column jump
/// whenever a longer cell enters the viewport. A new result set or a column
/// change gets a fresh natural layout; scrolling does not.
export function useTableColumnWidths(
  tableRef: Accessor<MutableRef<HTMLTableElement | null>>,
  key: Accessor<string>,
  ready: Accessor<boolean>,
) {
  const [layout, setLayout] = createSignal<{
    key: string;
    widths: number[];
  }>({ key: key(), widths: [] });
  const widths = createMemo(() => (layout().key === key() ? layout().widths : []));
  createEffect(
    on(
      () => [key(), layout().key, tableRef(), widths().length, ready()],
      () => {
        if (!ready() || widths().length > 0) return;
        const cells = tableRef().current?.tHead?.rows[0]?.cells;
        if (!cells) return;
        const measured = Array.from(cells, (cell) => cell.getBoundingClientRect().width);
        if (measured.some((width) => width > 0)) setLayout({ key: key(), widths: measured });
      },
    ),
  );
  return widths;
}
