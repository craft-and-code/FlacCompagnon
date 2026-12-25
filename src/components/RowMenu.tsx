import { For, Show, createEffect, on, onCleanup } from "solid-js";
// Right-click menu on a results row. It gathers actions the row already has
// (inspect, play, reveal, rename, remove) and adds Copy Paths; with several
// rows selected, the file actions apply to all of them. Anchored at the click
// like ColumnMenu, and shares its backdrop.
import "./ColumnMenu.css";
import "./RowMenu.css";

export interface RowMenuItem {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  /// A line above this item.
  separated?: boolean;
  run: () => void;
}

export function RowMenu(props: {
  at: { x: number; y: number } | null;
  title: string | null;
  items: RowMenuItem[];
  onClose: () => void;
}) {
  createEffect(
    on(
      () => props.at,
      (at) => {
        if (!at) return;
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === "Escape") props.onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        onCleanup(() => document.removeEventListener("keydown", onKeyDown));
      },
    ),
  );
  // Keep the menu inside the window when the click is near its edge.
  const position = () => {
    const at = props.at ?? { x: 0, y: 0 };
    const height = 32 + props.items.length * 26;
    return {
      left: `${Math.max(4, Math.min(at.x, window.innerWidth - 240))}px`,
      top: `${Math.max(4, Math.min(at.y, window.innerHeight - height))}px`,
    };
  };
  return (
    <Show when={props.at}>
      <div
        class="column-menu-backdrop"
        onClick={props.onClose}
        onContextMenu={(ev) => {
          ev.preventDefault();
          props.onClose();
        }}
      >
        <div
          class="checkbox-popup row-menu"
          role="menu"
          style={position()}
          onClick={(ev) => ev.stopPropagation()}
        >
          <Show when={props.title}>
            <p class="row-menu-title">{props.title}</p>
          </Show>
          <For each={props.items}>
            {(item) => (
              <>
                <Show when={item.separated}>
                  <div class="checkbox-popup-separator" role="separator" />
                </Show>
                <button
                  type="button"
                  role="menuitem"
                  class="checkbox-popup-row row-menu-item"
                  disabled={item.disabled}
                  onClick={() => {
                    props.onClose();
                    item.run();
                  }}
                >
                  <span>{item.label}</span>
                  <Show when={item.shortcut}>
                    <span class="row-menu-shortcut">{item.shortcut}</span>
                  </Show>
                </button>
              </>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
}
