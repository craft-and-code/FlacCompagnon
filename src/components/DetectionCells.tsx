import { StatusBadge } from "@phemios/ui";
// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { bandwidthHintText } from "../format";
import type { FileAnalysis } from "../types";
import { For } from "solid-js";
import { ResultFilterBadge } from "./ResultFilterBadge";
import { fileDetectionLabels, type ResultFilterControls } from "./resultFilters";
import "./ResultCells.css";

export function DetectionsCell(props: { file: FileAnalysis; controls?: ResultFilterControls }) {
  const hint = () => props.file.lossy_bandwidth_hint;
  const explanation = () => {
    const bandwidth = hint();
    return bandwidth && `${bandwidthHintText(bandwidth)} Very weak residual energy can extend above this cutoff. Source material, encoder settings, and deliberate filtering can all limit bandwidth. This is a listening cue. The encoding history remains unknown.`;
  };

  return (
    <td class="detections" title={props.file.detections.detail}>
      <For each={fileDetectionLabels(props.file)}>
        {(label) => label === "—" ? <span class="c-muted">—</span> : (
          <ResultFilterBadge
            filter={label}
            controls={props.controls}
            class={label === "Bandwidth hint" ? "bandwidth-hint" : undefined}
            title={label === "Bandwidth hint" ? explanation() ?? undefined : props.file.detections.detail}
          >
            {label}
          </ResultFilterBadge>
        )}
      </For>
    </td>
  );
}
/// Custom chip rather than the official DSD / Hi-Res Audio logos, which are
/// trademarked. Granted only when no detection contradicts the claim.
export function QualityBadgeCell(props: { badge: string | null }) {
  return (
    <>
      {(() => {
        const { badge } = props;
        if (!badge) return <td class="c-muted">—</td>;
        const unverified = badge.includes("unverified");
        const dsdSource = badge.includes("DSD source");
        const title = unverified
          ? "Container header is authentic, but the content could not be analyzed (ffmpeg not found)."
          : dsdSource
            ? "Hi-Res PCM carrying the sigma-delta noise signature of a DSD master — verified by analysis."
            : "Verified by analysis: the claimed quality is not contradicted by any detection.";
        const label = badge.replace(" (unverified)", "?").replace(" (DSD source)", "·DSD");
        return (
          <td>
            <StatusBadge
              class="qbadge has-tip"
              tone={unverified ? "muted" : "quality"}
              title={title}
            >
              {label}
            </StatusBadge>
          </td>
        );
      })()}
    </>
  );
}
