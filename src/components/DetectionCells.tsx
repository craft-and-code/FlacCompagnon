import { StatusBadge } from "@phemios/ui";
// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { bandwidthHintText } from "../format";
import { useLanguage } from "../inspection/translation";
import type { FileAnalysis } from "../types";
import { For, Show } from "solid-js";
import { ResultFilterBadge } from "./ResultFilterBadge";
import { fileDetectionLabels, filterLabel, type ResultFilter, type ResultFilterControls } from "./resultFilters";
import "./ResultCells.css";

export function DetectionsCell(props: { file: FileAnalysis; controls?: ResultFilterControls }) {
  return (
    <td class="detections" title={props.file.detections.detail}>
      <DetectionBadges file={props.file} controls={props.controls} />
    </td>
  );
}

const badgeDescriptions: Partial<Record<ResultFilter, [string, string]>> = {
  Clean: ["The checks performed found no anomaly.", "Les contrôles effectués n’ont relevé aucune anomalie."],
  Transcoded: ["The analysis found signs of a lossy source.", "L’analyse a relevé des indices d’une source avec perte."],
  Upsampled: ["The analysis found signs of upsampling.", "L’analyse a relevé des indices de suréchantillonnage."],
  Upscaled: ["The analysis found signs of increased bit depth.", "L’analyse a relevé des indices d’augmentation de la profondeur en bits."],
  Lossy: ["The current encoding uses lossy compression.", "L’encodage actuel utilise une compression avec perte."],
  "Digital silence": ["The decoded samples are all zero.", "Tous les échantillons décodés sont à zéro."],
};

export function DetectionBadges(props: {
  file: Parameters<typeof fileDetectionLabels>[0];
  controls?: ResultFilterControls;
}) {
  const t = useLanguage();
  const hint = () => props.file.lossy_bandwidth_hint;
  const explanation = () => {
    const bandwidth = hint();
    return bandwidth && `${bandwidthHintText(bandwidth)} Very weak residual energy can extend above this cutoff. Source material, encoder settings, and deliberate filtering can all limit bandwidth. This is a listening cue. The encoding history remains unknown.`;
  };
  function badgeTitle(label: ResultFilter) {
    if (label === "Bandwidth hint") return explanation() ?? undefined;
    if (label === "Error") return props.file.error ?? undefined;
    const detail = props.file.detections?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    const description = badgeDescriptions[label];
    return !props.controls && description ? t(...description) : undefined;
  }

  return (
    <For each={fileDetectionLabels(props.file)}>
      {(label) => label === "—" ? <span class="c-muted">—</span> : (
        <ResultFilterBadge
          filter={label}
          controls={props.controls}
          class={label === "Bandwidth hint" ? "bandwidth-hint" : undefined}
          title={badgeTitle(label)}
        >
          {filterLabel(label, t)}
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
