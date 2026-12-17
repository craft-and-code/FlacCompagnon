import { ChevronLeft, ChevronRight } from "lucide-solid";
import { createSignal } from "solid-js";
import { IconButton } from "./IconButton";
import "./ResultsPagination.css";

export function ResultsPagination(props: {
  page: number;
  pages: number;
  offset: number;
  count: number;
  total: number;
  disabled: boolean;
  onPage: (page: number) => void;
}) {
  const [draft, setDraft] = createSignal<string | null>(null);
  const number = new Intl.NumberFormat("en");
  const go = (page: number) => {
    setDraft(null);
    if (Number.isInteger(page) && page >= 0 && !props.disabled) props.onPage(page);
  };
  return (
    <nav class="results-pagination" aria-label="Results pagination">
      <span aria-live="polite">
        {number.format(props.offset + 1)}–{number.format(props.offset + props.count)} /{" "}
        {number.format(props.total)}
      </span>
      <IconButton
        icon={<ChevronLeft size={14} strokeWidth={1.6} aria-hidden="true" />}
        title="Previous page"
        disabled={props.disabled || props.page === 0}
        onClick={() => go(props.page - 1)}
      />
      <label>
        <span>Page</span>
        <input
          type="number"
          min={1}
          max={props.pages}
          value={draft() ?? String(props.page + 1)}
          disabled={props.disabled}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onChange={(event) => go(event.currentTarget.valueAsNumber - 1)}
          onKeyDown={(event) => {
            if (event.key === "Enter") go(event.currentTarget.valueAsNumber - 1);
            if (event.key === "Escape") setDraft(null);
          }}
        />
        <span>of {number.format(props.pages)}</span>
      </label>
      <IconButton
        icon={<ChevronRight size={14} strokeWidth={1.6} aria-hidden="true" />}
        title="Next page"
        disabled={props.disabled || props.page + 1 === props.pages}
        onClick={() => go(props.page + 1)}
      />
    </nav>
  );
}
