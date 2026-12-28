import { createMemo, Show } from "solid-js";
// The footer's left section: total duration + size of every imported file,
// and the same pair for the current selection once there is one — same "· N"
// separator pattern as ResultsSummary uses above the table, without the word
// itself (ResultsSummary's own count line already spells out "N selected"
// right above this one, so repeating the word here was redundant).
// Deliberately ignores the search filter (see App.tsx's Footer wiring): the
// filter only ever changes what's *drawn*, so summing what it hides would
// make the total silently shrink while typing, which isn't what "total
// imported" means.
import { fmtDurationLong, fmtSize, hasDuration } from "../format";
import type { FileAnalysis } from "../types";
import "./FooterStats.css";
export interface FooterStatsProps {
  files: FileAnalysis[];
  selectedPaths: string[];
  showDuration?: boolean;
}
function totals(files: FileAnalysis[], showDuration: boolean) {
  let duration = 0;
  let size = 0;
  let partial = false;
  for (const f of files) {
    if (hasDuration(f.duration_secs)) duration += f.duration_secs;
    else partial = true;
    size += f.size_bytes;
  }
  if (!showDuration || !duration) return fmtSize(size);
  return `${partial ? "≥ " : ""}${fmtDurationLong(duration)} · ${fmtSize(size)}`;
}
export function FooterStats(props: FooterStatsProps) {
  const all = createMemo(() => totals(props.files, props.showDuration !== false));
  const selectedSet = createMemo(() => new Set(props.selectedPaths));
  const selected = createMemo(() =>
    selectedSet().size > 0
      ? totals(props.files.filter((f) => selectedSet().has(f.path)), props.showDuration !== false)
      : null,
  );
  return (
    <div class="footer-stats">
      <span>{all()}</span>
      <Show when={selected()}>
        <span class="footer-stats-selected">· {selectedSet().size} · {selected()}</span>
      </Show>
    </div>
  );
}
