import { createMemo, For } from "solid-js";
import type { FileAnalysis } from "../types";
import {
  VERDICT_LABELS,
  VERDICT_LEVELS,
  VERDICT_MEANINGS,
  verdictOf,
  type VerdictLevel,
} from "../verdict";
import { VerdictIcon } from "./VerdictCell";
import "./VerdictLegend.css";

export type VerdictCounts = ReadonlyMap<VerdictLevel, number>;

export function countVerdicts(files: readonly FileAnalysis[]): Map<VerdictLevel, number> {
  const totals = new Map(VERDICT_LEVELS.map((level) => [level, 0]));
  for (const file of files) {
    const { level } = verdictOf(file);
    totals.set(level, (totals.get(level) ?? 0) + 1);
  }
  return totals;
}

/** What each verdict means and how many files have it: under the table, and
 *  on the analysis screen while the counts are still growing. */
export function VerdictLegend(
  props: { files: readonly FileAnalysis[] } | { counts: VerdictCounts },
) {
  const counts = createMemo(() => ("counts" in props ? props.counts : countVerdicts(props.files)));
  // Best first here, the order people read a summary in; sorting is worst first.
  const levels = [...VERDICT_LEVELS].reverse();
  return (
    <ul class="verdict-legend" aria-label="Verdict legend">
      <For each={levels}>
        {(level) => (
          <li title={VERDICT_MEANINGS[level]} data-empty={!counts().get(level)}>
            <span class={`verdict verdict-${level}`}>
              <VerdictIcon level={level} size={13} />
              {VERDICT_LABELS[level]}
            </span>
            <span class="verdict-legend-count">{counts().get(level) ?? 0}</span>
          </li>
        )}
      </For>
    </ul>
  );
}
