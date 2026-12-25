import { StatusBadge, type StatusTone } from "@phemios/ui";
import type { JSX } from "solid-js";
import type { ResultFilter, ResultFilterControls } from "./resultFilters";
import "./ResultFilterBadge.css";

const tones: Partial<Record<ResultFilter, StatusTone>> = {
  Clean: "clean",
  Transcoded: "transcoded",
  Upsampled: "upsampled",
  Upscaled: "upscaled",
  Error: "error",
  "Missing files": "error",
  "MD5 mismatch": "error",
};
const names: Partial<Record<ResultFilter, string>> = { Lossy: "Filter lossy tracks" };

export function ResultFilterBadge(props: {
  filter: ResultFilter;
  controls?: ResultFilterControls;
  title?: string;
  class?: string;
  children: JSX.Element;
}) {
  const badge = () => (
    <StatusBadge
      tone={tones[props.filter] ?? "muted"}
      title={props.controls ? undefined : props.title}
      class={props.controls ? undefined : [props.class, props.title?.trim() && "has-tip"].filter(Boolean).join(" ")}
    >
      {props.children}
    </StatusBadge>
  );
  return props.controls ? (
    <button
      type="button"
      class={`result-filter-chip ${props.class ?? ""}`}
      aria-label={names[props.filter] ?? `Filter by ${props.filter.toLowerCase()}`}
      aria-pressed={props.controls.active(props.filter)}
      title={props.title ?? `Show only: ${props.filter}`}
      onClick={(event) => {
        event.stopPropagation();
        props.controls?.select(props.filter);
      }}
    >
      {badge()}
    </button>
  ) : (
    badge()
  );
}
