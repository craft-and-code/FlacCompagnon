import { StatusBadge, type StatusTone } from "@phemios/ui";
// The result table's non-trivial cells: the ones that carry a colour, a
// tooltip explaining the reasoning, or both. Grouped here so a row stays
// readable and each cell's colour rules live next to the text that explains
// them.
import { detectionLabels } from "../format";
import type { Detections } from "./../types";
import "./ResultCells.css";
export function DetectionsCell(props: { d: Detections }) {
  return (
    <>
      {(() => {
        const { d } = props;
        const tags = detectionLabels(d).map((label) => ({
          cls: label === "—" ? "c-muted" : `t-${label.toLowerCase()}`,
          label,
        }));
        return (
          <td class="detections" title={d.detail}>
            {tags.map((t, i) => (
              <StatusBadge
                class="tag"
                tone={t.label === "—" ? "muted" : (t.label.toLowerCase() as StatusTone)}
              >
                {i > 0 && " "}
                {t.label}
              </StatusBadge>
            ))}
          </td>
        );
      })()}
    </>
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
