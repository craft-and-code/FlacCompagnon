import type { JSX } from "solid-js";
import "./SearchInput.css";

/** Search edits keep native selection, with a double-click selecting the full query. */
export function SearchInput(props: JSX.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      class={`phemios-search-input ${props.class ?? ""}`}
      type="search"
      autocomplete="off"
      autocorrect="off"
      autocapitalize="none"
      spellcheck={false}
      onDblClick={(event) => {
        const listener = props.onDblClick;
        if (typeof listener === "function") listener(event);
        else listener?.[0](listener[1], event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.currentTarget.select();
      }}
    />
  );
}
