import { StatusBadge } from "@phemios/ui";
// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { bandwidthHintText } from "../format";
import type { FileAnalysis } from "../types";
import { For, Show } from "solid-js";
import { ResultFilterBadge } from "./ResultFilterBadge";
import { fileDetectionLabels, type ResultFilterControls } from "./resultFilters";
import "./ResultCells.css";

export function DetectionsCell(props: { file: FileAnalysis; controls?: ResultFilterControls }) {
  return (
    <td class="detections" title={props.file.detections.detail}>
      <DetectionBadges file={props.file} controls={props.controls} />
    </td>
  );
}

export function DetectionBadges(props: { file: FileAnalysis; controls?: ResultFilterControls }) {
  const hint = () => props.file.lossy_bandwidth_hint;
  const explanation = () => {
    const bandwidth = hint();
    return bandwidth && `${bandwidthHintText(bandwidth)} Very weak residual energy can extend above this cutoff. Source material, encoder settings, and deliberate filtering can all limit bandwidth. This is a listening cue. The encoding history remains unknown.`;
  };

  return (
    <For each={fileDetectionLabels(props.file)}>
      {(label) => label === "—" ? <span class="c-muted">—</span> : (
        <ResultFilterBadge
          filter={label}
          controls={props.controls}
          class={label === "Bandwidth hint" ? "bandwidth-hint" : undefined}
          title={label === "Bandwidth hint"
            ? explanation() ?? undefined
            : label === "Error" ? props.file.error ?? undefined : props.file.detections.detail}
        >
          {label}
        </ResultFilterBadge>
      )}
    </For>
  );
}
/// Custom chip rather than the official DSD / Hi-Res Audio logos, which are
/// trademarked. Granted only when no detection contradicts the claim.
export function QualityBadgeCell(props: { badge: string | null }) {
  return (
    <Show when={props.badge} fallback={<td class="c-muted">—</td>}>
      {(badge) => <td><QualityBadge badge={badge()} /></td>}
    </Show>
  );
}

export function QualityBadge(props: { badge: string }) {
  const unverified = () => props.badge.includes("unverified");
  const title = () => unverified()
    ? "Container header is authentic, but the content could not be analyzed (ffmpeg not found)."
    : props.badge.includes("DSD source")
      ? "Hi-Res PCM carrying the sigma-delta noise signature of a DSD master — verified by analysis."
      : "Verified by analysis: the claimed quality is not contradicted by any detection.";
  return (
    <StatusBadge class="qbadge has-tip" tone={unverified() ? "muted" : "quality"} title={title()}>
      {props.badge.replace(" (unverified)", "?").replace(" (DSD source)", "·DSD")}
    </StatusBadge>
  );
}
