import type { LucideIcon } from "lucide-solid";
import { For, createEffect, onCleanup, onMount } from "solid-js";
import "./PreferencesTabs.css";

type Tab<Id extends string> = { id: Id; title: string; icon: LucideIcon };

/** Mirrors Phémios SettingsTabs: moving focus activates the tab and reveals it in the strip. */
export function PreferencesTabs<Id extends string>(props: {
  items: readonly Tab<Id>[];
  active: Id;
  onActivate: (id: Id) => void;
  panelId: string;
}) {
  let tabList!: HTMLDivElement;
  const activeTab = () =>
    tabList.querySelector<HTMLButtonElement>(`#${props.panelId}-tab-${CSS.escape(props.active)}`);

  onMount(() => {
    const origin = document.activeElement;
    const frame = requestAnimationFrame(() => activeTab()?.focus({ preventScroll: true }));
    onCleanup(() => {
      cancelAnimationFrame(frame);
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    });
  });
  createEffect(() => {
    const selected = activeTab();
    if (!selected) return;

    const reveal = () => {
      const strip = tabList.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      tabList.scrollLeft +=
        Math.min(0, tab.left - strip.left) + Math.max(0, tab.right - strip.right);
    };

    const observer = new ResizeObserver(reveal);
    observer.observe(tabList);
    observer.observe(selected);
    reveal();
    onCleanup(() => observer.disconnect());
  });

  return (
    <div
      ref={tabList}
      class="preferences-tabs"
      role="tablist"
      aria-orientation="horizontal"
      aria-label="Settings sections"
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const count = props.items.length;
        const index = props.items.findIndex((tab) => tab.id === props.active);
        const next =
          event.key === "ArrowRight"
            ? (index + 1) % count
            : event.key === "ArrowLeft"
              ? (index + count - 1) % count
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? count - 1
                  : -1;
        const tab = props.items[next];
        if (!tab) return;
        event.preventDefault();
        props.onActivate(tab.id);
        event.currentTarget
          .querySelectorAll<HTMLButtonElement>('[role="tab"]')
          [next]?.focus({ preventScroll: true });
      }}
    >
      <For each={props.items}>
        {(tab) => (
          <button
            type="button"
            role="tab"
            id={`${props.panelId}-tab-${tab.id}`}
            aria-selected={props.active === tab.id}
            aria-controls={props.panelId}
            tabindex={props.active === tab.id ? 0 : -1}
            onClick={(event) => {
              props.onActivate(tab.id);
              event.currentTarget.focus({ preventScroll: true });
            }}
          >
            <tab.icon aria-hidden="true" />
            {tab.title}
          </button>
        )}
      </For>
    </div>
  );
}
