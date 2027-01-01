import { For, Show, createEffect, on, onCleanup } from "solid-js";
import { useLanguage } from "../inspection/translation";
import { Button } from "@phemios/ui";
// Right-click menu on the results table's header: check/uncheck a column to
// show or hide it — see useColumnPrefs.ts for how the choice is computed and
// persisted. Reordering itself lives outside this menu entirely: press and
// hold a header cell in the table and drag it (useColumnDrag.ts), the same
// direct-manipulation gesture the table's own rows already use
// (useRowDrag.ts) — this menu used to also carry a pair of up/down buttons
// for it, which the header drag replaced.
//
// Anchored at the click position (a plain backdrop + absolutely-positioned
// panel) rather than centered like Modal.tsx: this is a small, transient
// picker dismissed by clicking anywhere else, not a dialog read top to
// bottom.
import "./ColumnMenu.css";
export interface ColumnMenuProps {
  open: boolean;
  /// Viewport coordinates from the triggering `contextmenu` event.
  x: number;
  y: number;
  rows: {
    col: { key: string; label: string };
    visible: boolean;
  }[];
  onToggle: (key: string) => void;
  onManualOrder?: () => void;
  onClose: () => void;
}
export function ColumnMenu(props: ColumnMenuProps) {
  const t = useLanguage();
  createEffect(
    on(
      () => [props.open, props.onClose],
      () => {
        if (!props.open) return;
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === "Escape") props.onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        onCleanup(() => document.removeEventListener("keydown", onKeyDown));
      },
    ),
  );
  return (
    <Show when={props.open}>
      <div
        class="column-menu-backdrop"
        onClick={props.onClose}
        onContextMenu={(ev) => {
          // A second right-click anywhere else closes this one instead of
          // stacking a new browser context menu on top of it.
          ev.preventDefault();
          props.onClose();
        }}
      >
        <div
          class="checkbox-popup column-menu"
          style={{ "--column-menu-x": `${props.x}px`, "--column-menu-y": `${props.y}px` }}
          onClick={(ev) => ev.stopPropagation()}
        >
          <p class="column-menu-hint">{t("To move a column, hold its header and drag it.", "Pour déplacer une colonne, maintenez son en-tête et faites-le glisser.")}</p>
          <Show when={props.onManualOrder}>
            {(reset) => (
              <>
                <Button class="column-menu-manual" tone="ghost" onClick={() => {
                  reset()();
                  props.onClose();
                }}>
                  Manual order
                </Button>
                <hr class="checkbox-popup-separator" />
              </>
            )}
          </Show>
          <For each={props.rows.map((row) => row.col)}>
            {(col) => (
              <label class="checkbox-popup-row">
                <input
                  type="checkbox"
                  checked={props.rows.find((row) => row.col.key === col.key)?.visible ?? false}
                  onInput={() => props.onToggle(col.key)}
                />
                {col.label}
              </label>
            )}
          </For>
        </div>
      </div>
    </Show>
  );
}
