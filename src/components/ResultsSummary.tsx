import { For, Show } from "solid-js";
// The chip strip above the table: how many files, and how many tripped each
// detection. Only non-zero counts get a chip, so a clean folder shows one
// chip rather than a row of zeroes.
import { Folder, PanelLeftOpen } from "lucide-solid";
import * as api from "../api";
import { DIGITAL_SILENCE, fmtFileCount } from "../format";
import type { FolderReport } from "../types";
import { ResultFilterBadge } from "./ResultFilterBadge";
import type { ResultFilterOption } from "./ResultFilterMenu";
import type { ResultFilter, ResultFilterControls } from "./resultFilters";
import { IconButton } from "./IconButton";
import "./ResultsSummary.css";
export interface ResultsSummaryProps {
  report: FolderReport;
  tagsOnly?: boolean;
  /// Deepest folder containing every listed file.
  rootPath: string;
  /// How many rows are currently selected; only shown once there's a
  /// selection, same as `visibleCount` only showing once a filter is active.
  selectedCount: number;
  /// How many rows the search filter (TopBar) currently shows; `null` when no
  /// filter is active, in which case the count line only shows the total —
  /// exactly as before the filter existed.
  visibleCount: number | null;
  filters: readonly ResultFilterOption[];
  filterControls: ResultFilterControls;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /// Present while the tag panel is closed: brings it back.
  onShowTags?: () => void;
}
const summaryFilters: readonly ResultFilter[] = [
  "Clean", "Error", "Upscaled", "Upsampled", "Transcoded", "Lossy", "Bandwidth hint",
  DIGITAL_SILENCE, "Missing files", "MD5 mismatch", "No MD5",
];

function caption(filter: ResultFilter, count: number) {
  switch (filter) {
    case "Error":
      return count === 1 ? "error" : "errors";
    case "Missing files":
      return "missing";
    case "Bandwidth hint":
      return count === 1 ? "bandwidth hint" : "bandwidth hints";
    case "MD5 mismatch":
      return count === 1 ? "MD5 mismatch" : "MD5 mismatches";
    case "No MD5":
      return "no MD5";
    default:
      return filter.toLowerCase();
  }
}

export function ResultsSummary(props: ResultsSummaryProps) {
  return (
    <div class="results-head">
      <div class="summary">
        <Show when={props.onShowTags}>
          {(open) => (
            <button
              type="button"
              class="results-tags-btn"
              title={props.tagsOnly ? "Edit tags for the selected tracks" : "Show the tag panel"}
              onClick={() => open()()}
            >
              <PanelLeftOpen size={14} strokeWidth={1.6} aria-hidden="true" />
              {props.tagsOnly ? "Edit selected tags…" : "Tags"}
            </button>
          )}
        </Show>
        <span class="count">
          {props.tagsOnly && "Tags · "}
          {fmtFileCount(props.report.files.length)}
          {props.selectedCount > 0 && (
            <span class="count-filtered"> · {props.selectedCount} selected</span>
          )}
          {props.visibleCount != null && (
            <span class="count-filtered"> · {props.visibleCount} shown</span>
          )}
        </span>{" "}
        <For each={summaryFilters}>
          {(label) => {
            const filter = props.filters.find((option) => option.label === label);
            return (
              <Show when={filter && (filter.count() > 0 || filter.active())}>
                <ResultFilterBadge filter={label} controls={props.filterControls}>
                  {filter?.count()} {caption(label, filter?.count() ?? 0)}
                </ResultFilterBadge>
              </Show>
            );
          }}
        </For>
      </div>
      <div class="results-meta">
        <span class="muted results-meta-path" title={props.rootPath}>
          {props.rootPath}
        </span>
        {props.rootPath && (
          <IconButton
            icon={<Folder size={14} strokeWidth={1.5} />}
            title="Open this folder"
            onClick={() => {
              api.openFolder(props.rootPath).catch((e) => props.onToast(String(e), "error"));
            }}
          />
        )}
      </div>
    </div>
  );
}
