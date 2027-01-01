import { IconButton } from "@phemios/ui";
import { Funnel } from "lucide-solid";
import { createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show } from "solid-js";
import { filterLabel, type ResultFilter } from "./resultFilters";
import { useLanguage } from "../inspection/translation";
import "./ResultFilterMenu.css";

export interface ResultFilterOption {
  label: ResultFilter;
  count: () => number;
  active: () => boolean;
  toggle: () => void;
}

export function ResultFilterMenu(props: {
  filters: readonly ResultFilterOption[];
  onClear: () => void;
  disabled: boolean;
}) {
  const t = useLanguage();
  const [open, setOpen] = createSignal(false);
  const panelId = createUniqueId();
  const activeCount = createMemo(() => props.filters.filter((filter) => filter.active()).length);
  let control!: HTMLDivElement;
  let trigger!: HTMLButtonElement;
  const closeAndFocusTrigger = () => {
    setOpen(false);
    trigger.focus();
  };

  createEffect(() => {
    if (props.disabled) {
      setOpen(false);
      return;
    }
    if (!open()) return;

    const closeOutside = (event: Event) => {
      if (event.target instanceof Node && !control.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeAndFocusTrigger();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape, true);
    });
  });

  return (
    <div ref={control}>
      <IconButton
        ref={trigger}
        icon={
          <>
            <Funnel size={16} strokeWidth={1.7} aria-hidden="true" />
            <Show when={activeCount()}>
              {(count) => (
                <span class="result-filter-badge" aria-hidden="true">
                  {count()}
                </span>
              )}
            </Show>
          </>
        }
        label={t("Filter results", "Filtrer les résultats")}
        size="compact"
        class="icon-btn topbar-toolbtn result-filter-trigger"
        classList={{ "result-filter-active": activeCount() > 0 }}
        disabled={props.disabled}
        aria-description={
          activeCount()
            ? `${activeCount()} ${activeCount() === 1 ? t("active filter", "filtre actif") : t("active filters", "filtres actifs")}`
            : undefined
        }
        aria-expanded={open()}
        aria-controls={panelId}
        onClick={() => setOpen(!open())}
      />
      <div
        id={panelId}
        class="checkbox-popup result-filter-panel"
        role="group"
        aria-label={t("Result filters", "Filtres des résultats")}
        hidden={!open()}
      >
        <For each={props.filters}>
          {(filter) => (
            <>
              <label class="checkbox-popup-row">
                <input type="checkbox" checked={filter.active()} onChange={filter.toggle} />
                {filterLabel(filter.label, t)}
                <span class="result-filter-count">{filter.count()}</span>
              </label>
              <Show when={filter.label === "Missing files"}>
                <hr class="checkbox-popup-separator" />
              </Show>
            </>
          )}
        </For>
        <button
          class="link-btn result-filter-clear"
          type="button"
          disabled={!activeCount()}
          onClick={() => {
            props.onClear();
            closeAndFocusTrigger();
          }}
        >
          {t("Clear filters", "Effacer les filtres")}
        </button>
      </div>
    </div>
  );
}
