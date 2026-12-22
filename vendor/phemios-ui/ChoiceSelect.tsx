import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  onMount,
  onCleanup,
} from "solid-js";
import { Portal } from "solid-js/web";
import { SearchInput } from "./SearchInput";
import "./ChoiceSelect.css";
import { nextChoice, createChoiceTypeahead, normalizeChoiceLabel } from "./choice-policy";
/** Themed single choice with keyboard selection, outside dismissal and a viewport-bound popup. */
export type ChoiceSelectProps = {
  value: string | number;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  onFocus?: () => void;
  filter?: { label: string; empty: string };
};
export function ChoiceSelect(props: ChoiceSelectProps) {
  const id = createUniqueId(),
    [open, setOpen] = createSignal(false),
    [active, setActive] = createSignal(0),
    [filterText, setFilterText] = createSignal(""),
    [position, setPosition] = createSignal({ left: 0, edge: 0, width: 0, height: 0, above: false });
  const options = createMemo(() => {
    const terms = normalizeChoiceLabel(filterText()).trim().split(/\s+/u);
    if (!props.filter || !terms[0]) return props.options;
    return props.options.filter(({ label }) => {
      const name = normalizeChoiceLabel(label);
      return terms.every((term) => name.includes(term));
    });
  });
  const typeahead = createChoiceTypeahead(() => props.options);
  const activeId = () => (open() && options()[active()] ? `${id}-choice-${active()}` : undefined);
  const revealActive = () => {
    const scroller = props.filter ? list : popup;
    const row = scroller?.querySelector(`[data-choice="${active()}"]`);
    if (!open() || !scroller || !row) return;
    const option = row.getBoundingClientRect(),
      bounds = scroller.getBoundingClientRect();
    if (option.top < bounds.top + 5) scroller.scrollTop += option.top - bounds.top - 5;
    else if (option.bottom > bounds.bottom - 5)
      scroller.scrollTop += option.bottom - bounds.bottom + 5;
  };
  let trigger!: HTMLButtonElement;
  let popup: HTMLDivElement | undefined, list: HTMLDivElement | undefined;
  let filterInput: HTMLInputElement | undefined;
  let anchor: DOMRect | undefined;
  function show() {
    if (props.disabled) return;
    // WebKit does not focus clicked buttons; combobox keyboard input must follow the popup.
    trigger.focus({ preventScroll: true });
    if (props.disabled || trigger.matches(":disabled")) return;
    typeahead.reset();
    setFilterText("");
    const rect = trigger.getBoundingClientRect();
    anchor = rect;
    const width = Math.max(140, rect.width);
    const height = Math.min(280, props.options.length * 38 + (props.filter ? 52 : 12));
    const view = trigger.ownerDocument.defaultView ?? window;
    const below = view.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const opensAbove = below < height && (!props.filter || above > below);
    setPosition({
      left: Math.max(8, Math.min(rect.left, view.innerWidth - width - 8)),
      edge: opensAbove
        ? props.filter
          ? view.innerHeight - rect.top + 4
          : Math.max(8, rect.top - height - 4)
        : rect.bottom + 4,
      width,
      height: Math.max(0, opensAbove ? above : below),
      above: opensAbove && !!props.filter,
    });
    const selected = props.options.findIndex((row) => row.value === String(props.value));
    setActive(
      selected >= 0 && !props.options[selected]?.disabled
        ? selected
        : nextChoice(props.options, -1, 1),
    );
    setOpen(true);
    queueMicrotask(() => {
      if (open() && props.filter) filterInput?.focus({ preventScroll: true });
      revealActive();
    });
  }
  createEffect(() => {
    if (props.disabled) setOpen(false);
  });
  function closeAndRefocus() {
    setOpen(false);
    trigger.focus({ preventScroll: true });
  }
  function choose(index: number) {
    if (props.disabled) return;
    const row = options()[index];
    if (row && !row.disabled) {
      props.onChange(row.value);
      closeAndRefocus();
    }
  }
  function filterKeys(event: KeyboardEvent) {
    if (event.isComposing || (event.key === "Enter" && event.keyCode === 229)) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
        event.preventDefault();
        setActive(nextChoice(options(), active(), event.key === "ArrowDown" ? 1 : -1));
        revealActive();
        break;
      case "Enter":
        event.preventDefault();
        event.stopPropagation();
        choose(active());
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeAndRefocus();
        break;
      case "Tab":
        closeAndRefocus();
        break;
    }
  }
  function keys(event: KeyboardEvent) {
    if (event.isComposing || (event.key === "Enter" && event.keyCode === 229)) return;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!open()) {
        show();
        return;
      }
      setActive(
        nextChoice(
          props.options,
          event.key === "Home" ? -1 : event.key === "End" ? props.options.length : active(),
          ["ArrowUp", "End"].includes(event.key) ? -1 : 1,
        ),
      );
      typeahead.reset();
      revealActive();
    } else if (event.key === "Enter" || event.key === " ") {
      if (props.filter) return;
      event.preventDefault();
      if (open()) choose(active());
      else show();
    } else if (event.key === "Escape" && open()) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") setOpen(false);
    else if (
      !props.filter &&
      event.key.length === 1 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      if (!open()) show();
      const match = typeahead.find(event.key, event.timeStamp, active());
      if (match >= 0) {
        event.preventDefault();
        setActive(match);
        queueMicrotask(revealActive);
      }
    }
  }
  onMount(() => {
    const doc = trigger.ownerDocument,
      view = doc.defaultView ?? window;
    const outside = (event: PointerEvent) => {
      if (
        event.target !== null &&
        "nodeType" in event.target &&
        !trigger.contains(event.target as Node) &&
        !popup?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const resize = () => setOpen(false);
    const scroll = (event: Event) => {
      if (
        !open() ||
        (event.target !== null &&
          "nodeType" in event.target &&
          popup?.contains(event.target as Node))
      )
        return;
      // Focus may queue a scroll before opening. Dismiss only if the anchored control moved.
      const rect = trigger.getBoundingClientRect();
      if (
        !anchor ||
        rect.top !== anchor.top ||
        rect.left !== anchor.left ||
        rect.width !== anchor.width ||
        rect.height !== anchor.height
      )
        setOpen(false);
    };
    doc.addEventListener("pointerdown", outside);
    view.addEventListener("resize", resize);
    view.addEventListener("scroll", scroll, true);
    onCleanup(() => {
      doc.removeEventListener("pointerdown", outside);
      view.removeEventListener("resize", resize);
      view.removeEventListener("scroll", scroll, true);
    });
  });
  return (
    <>
      <button
        ref={(element) => {
          trigger = element;
        }}
        type="button"
        class="choice-select"
        role={props.filter ? undefined : "combobox"}
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={open() ? `${id}-choices` : undefined}
        aria-activedescendant={props.filter ? undefined : activeId()}
        aria-label={props.label ?? "Choose"}
        disabled={props.disabled}
        onFocus={props.onFocus}
        onKeyDown={keys}
        onClick={() => (open() ? setOpen(false) : show())}
      >
        <span>
          {props.options.find((row) => row.value === String(props.value))?.label ??
            String(props.value)}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <Show when={open()}>
        <Portal mount={trigger.closest("dialog[open]") ?? trigger.ownerDocument.body}>
          <div
            ref={(element) => {
              popup = element;
            }}
            class="choice-options"
            classList={{ "choice-options-filtered": !!props.filter }}
            onContextMenu={(event) => event.preventDefault()}
            style={{
              left: `${position().left}px`,
              top: position().above ? undefined : `${position().edge}px`,
              bottom: position().above ? `${position().edge}px` : undefined,
              width: `${position().width}px`,
              "max-height": props.filter ? `${Math.min(280, position().height)}px` : undefined,
            }}
          >
            <Show when={props.filter}>
              {(filter) => (
                <SearchInput
                  ref={(element) => {
                    filterInput = element;
                  }}
                  class="choice-filter"
                  role="combobox"
                  aria-label={filter().label}
                  aria-autocomplete="list"
                  aria-expanded="true"
                  aria-controls={`${id}-choices`}
                  aria-activedescendant={activeId()}
                  placeholder={filter().label}
                  value={filterText()}
                  onInput={(event) => {
                    setFilterText(event.currentTarget.value);
                    setActive(nextChoice(options(), -1, 1));
                    if (list) list.scrollTop = 0;
                  }}
                  onKeyDown={filterKeys}
                />
              )}
            </Show>
            <div
              ref={(element) => {
                list = element;
              }}
              class="choice-options-list"
              id={`${id}-choices`}
              role="listbox"
              aria-label={props.label ?? "Choose"}
            >
              <For each={options()}>
                {(row, index) => (
                  <div
                    role="option"
                    id={`${id}-choice-${index()}`}
                    data-choice={index()}
                    aria-selected={row.value === String(props.value)}
                    aria-disabled={row.disabled ?? false}
                    classList={{ active: active() === index() }}
                    onPointerMove={() => {
                      if (!row.disabled) setActive(index());
                    }}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(index())}
                  >
                    {row.label}
                  </div>
                )}
              </For>
            </div>
            <Show when={props.filter && options().length === 0}>
              <span class="choice-filter-empty" role="status">
                {props.filter?.empty}
              </span>
            </Show>
          </div>
        </Portal>
      </Show>
    </>
  );
}
