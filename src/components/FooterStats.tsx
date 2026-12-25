import { createMemo } from "solid-js";
// The footer's left section: total duration + size of every imported file,
// and the same pair for the current selection once there is one — same "· N"
// separator pattern as ResultsSummary uses above the table, without the word
// itself (ResultsSummary's own count line already spells out "N selected"
// right above this one, so repeating the word here was redundant).
// Deliberately ignores the search filter (see App.tsx's Footer wiring): the
// filter only ever changes what's *drawn*, so summing what it hides would
// make the total silently shrink while typing, which isn't what "total
// imported" means.
import { fmtDurationLong, fmtSize } from "../format";
import type { FileAnalysis } from "../types";
import "./FooterStats.css";
export interface FooterStatsProps {
  files: FileAnalysis[];
  selectedPaths: string[];
  showDuration?: boolean;
}
function totals(files: FileAnalysis[]) {
  let duration = 0;
  let size = 0;
  for (const f of files) {
    duration += f.duration_secs;
    size += f.size_bytes;
  }
  return { duration, size };
}
export function FooterStats(props: FooterStatsProps) {
  const all = createMemo(() => totals(props.files));
  const selectedSet = createMemo(() => new Set(props.selectedPaths));
  const selected = createMemo(() =>
    selectedSet().size > 0 ? totals(props.files.filter((f) => selectedSet().has(f.path))) : null,
  );
  return (
    <div class="footer-stats">
      <span>
        {props.showDuration !== false && `${fmtDurationLong(all().duration)} · `}
        {fmtSize(all().size)}
      </span>
      {selected() && (
        <span class="footer-stats-selected">
          · {selectedSet().size} ·{" "}
          {props.showDuration !== false && `${fmtDurationLong(selected()?.duration ?? 0)} · `}
          {fmtSize(selected()?.size ?? 0)}
        </span>
      )}
    </div>
  );
}
