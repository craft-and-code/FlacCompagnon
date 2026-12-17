import { createMemo, For } from "solid-js";
import type { FileAnalysis } from "../types";
import { VERDICT_LABELS, VERDICT_LEVELS, VERDICT_MEANINGS, verdictOf } from "../verdict";
import { VerdictIcon } from "./VerdictCell";
import "./VerdictLegend.css";

/** What each verdict means and how many listed files have it, under the table. */
export function VerdictLegend(props: { files: FileAnalysis[] }) {
  const counts = createMemo(() => {
    const totals = new Map(VERDICT_LEVELS.map((level) => [level, 0]));
    for (const file of props.files) {
      const { level } = verdictOf(file);
      totals.set(level, (totals.get(level) ?? 0) + 1);
    }
    return totals;
  });
  // Best first here, the order people read a summary in; sorting is worst first.
  const levels = [...VERDICT_LEVELS].reverse();
  return (
    <ul class="verdict-legend" aria-label="Verdict legend">
      <For each={levels}>
        {(level) => (
          <li title={VERDICT_MEANINGS[level]} data-empty={counts().get(level) === 0}>
            <span class={`verdict verdict-${level}`}>
              <VerdictIcon level={level} size={13} />
              {VERDICT_LABELS[level]}
            </span>
            <span class="verdict-legend-count">{counts().get(level)}</span>
          </li>
        )}
      </For>
    </ul>
  );
}
