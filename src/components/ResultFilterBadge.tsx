import { StatusBadge, type StatusTone } from "@phemios/ui";
import type { JSX } from "solid-js";
import { useLanguage } from "../inspection/translation";
import { filterLabel, type ResultFilter, type ResultFilterControls } from "./resultFilters";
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
  const t = useLanguage();
  const label = () => filterLabel(props.filter, t);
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
      aria-label={t(names[props.filter] ?? `Filter by ${props.filter.toLowerCase()}`, "Filtrer par " + label())}
      aria-pressed={props.controls.active(props.filter)}
      title={props.title ?? t(`Show only: ${props.filter}`, "Afficher uniquement « " + label() + " »")}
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
