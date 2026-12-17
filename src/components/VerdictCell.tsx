import { Ban, CircleCheck, CircleHelp, CircleX, TriangleAlert } from "lucide-solid";
import type { JSX } from "solid-js";
import type { FileAnalysis } from "../types";
import { VERDICT_LABELS, VERDICT_MEANINGS, verdictOf, type VerdictLevel } from "../verdict";
import "./VerdictCell.css";

/// Colour is never the only cue: each level also has its own icon shape and word.
export function VerdictIcon(props: { level: VerdictLevel; size?: number }): JSX.Element {
  const size = props.size ?? 14;
  const common = { size, strokeWidth: 2.2, "aria-hidden": true } as const;
  switch (props.level) {
    case "ok":
      return <CircleCheck {...common} />;
    case "notice":
      // The OK tick inside a second ring: still OK, with a note to read.
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width={2}
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10.5" />
          <circle cx="12" cy="12" r="6.5" />
          <path d="m9.75 12 1.5 1.5 3-3" />
        </svg>
      );
    case "doubtful":
      return <CircleHelp {...common} />;
    case "fake":
      return <CircleX {...common} />;
    case "damaged":
      return <TriangleAlert {...common} />;
    case "unreadable":
      return <Ban {...common} />;
  }
}

/** The results table's one-word answer to "can I trust this file?". */
export function VerdictCell(props: { file: FileAnalysis }) {
  const verdict = () => verdictOf(props.file);
  return (
    <td
      class="verdict-cell has-tip"
      title={`${VERDICT_LABELS[verdict().level]}: ${VERDICT_MEANINGS[verdict().level]}.\n${verdict().reason}`}
    >
      <span class={`verdict verdict-${verdict().level}`}>
        <VerdictIcon level={verdict().level} />
        {VERDICT_LABELS[verdict().level]}
      </span>
    </td>
  );
}
