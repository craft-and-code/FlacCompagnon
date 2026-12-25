import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import { ALL_COLUMNS } from "./resultColumns";

interface ColumnPreference {
  key: string;
  defaultVisible: boolean;
  initialAfter?: string;
  reveals?: string;
}

interface StoredPrefs {
  order: string[];
  hidden: string[];
}

function load(key: string): StoredPrefs {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      if (Array.isArray(parsed.order) && Array.isArray(parsed.hidden)) {
        return { order: parsed.order, hidden: parsed.hidden };
      }
    }
  } catch {
    /* Storage can be disabled. */
  }
  return { order: [], hidden: [] };
}

/** A new column inherits its default visibility until it has a saved preference. */
export function reconcile(stored: StoredPrefs, columns: readonly ColumnPreference[] = ALL_COLUMNS) {
  const keys = new Set(columns.map((column) => column.key));
  const order = [...new Set(stored.order.filter((key) => keys.has(key)))];
  const seen = new Set(order);
  const hidden = new Set(stored.hidden.filter((key) => keys.has(key)));
  for (const column of columns) {
    if (!seen.has(column.key)) {
      const anchor = column.initialAfter ? order.indexOf(column.initialAfter) : -1;
      order.splice(anchor < 0 ? order.length : anchor + 1, 0, column.key);
      if (!column.defaultVisible) hidden.add(column.key);
      if (column.reveals) hidden.delete(column.reveals);
    }
  }
  return { order, hidden };
}

export function useColumnPreferences<T extends ColumnPreference>(
  columns: Accessor<readonly T[]>,
  storageKey: string,
) {
  const [stored, setStored] = createSignal(load(storageKey));
  const state = createMemo(() => reconcile(stored(), columns()));
  const byKey = createMemo(() => new Map(columns().map((column) => [column.key, column])));
  createEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(stored()));
    } catch {
      /* Storage can be disabled. */
    }
  });
  const update = (order: string[], hidden: Set<string>) => {
    // An extended tag may appear again in another album. Keep its saved
    // visibility even while the current table has no column for that tag.
    const unavailable = (key: string) => !byKey().has(key);
    setStored((previous) => ({
      order: [...order, ...previous.order.filter(unavailable)],
      hidden: [...hidden, ...previous.hidden.filter(unavailable)],
    }));
  };
  const toggle = (key: string) => {
    if (!byKey().has(key)) return;
    const { order, hidden } = state();
    const next = new Set(hidden);
    if (!next.delete(key)) next.add(key);
    update(order, next);
  };
  const reorder = (key: string, target: { key: string; before: boolean }) => {
    if (key === target.key || !byKey().has(key)) return;
    const { order, hidden } = state();
    const remaining = order.filter((item) => item !== key);
    const index = remaining.indexOf(target.key);
    if (index < 0) return;
    remaining.splice(index + (target.before ? 0 : 1), 0, key);
    update(remaining, hidden);
  };
  const reset = () => setStored({ order: [], hidden: [] });
  const inOrder = createMemo(() =>
    state()
      .order.map((key) => byKey().get(key))
      .filter((column): column is T => column != null),
  );
  const visibleColumns = createMemo(() =>
    inOrder().filter((column) => !state().hidden.has(column.key)),
  );
  const menuRows = createMemo(() =>
    inOrder().map((col) => ({ col, visible: !state().hidden.has(col.key) })),
  );
  return {
    get visibleColumns() {
      return visibleColumns();
    },
    get menuRows() {
      return menuRows();
    },
    toggle,
    reorder,
    reset,
  };
}

export function useColumnPrefs() {
  return useColumnPreferences(() => ALL_COLUMNS, "resultColumns");
}
