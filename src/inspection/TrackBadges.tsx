import { StatusBadge } from "@phemios/ui";
import ShieldCheck from "lucide-solid/icons/shield-check";
import { Show } from "solid-js";
import { DetectionBadges, QualityBadge } from "../components/DetectionCells";
import type { FileAnalysis } from "../types";
import { sourceQuality } from "./qualityEvidence";
import "./TrackBadges.css";

export function BadgedTrackTitle(props: { file: FileAnalysis }) {
  return (
    <div class="track-title">
      <h2 title={props.file.file_name}>{props.file.file_name}</h2>
      <TrackBadges file={props.file} />
    </div>
  );
}

/** Container quality and analysis findings describe different properties. */
function TrackBadges(props: { file: FileAnalysis }) {
  const quality = () => {
    const { quality } = sourceQuality(props.file);
    if (quality === "cd") return "CD";
    if (quality === "hires") return "Hi-Res";
    if (quality === "dsd") return props.file.format;
  };
  return (
    <div class="track-badges" role="group" aria-label="Track integrity, quality and detections">
      <Show when={!props.file.error && props.file.flac_md5?.state === "Match"}>
        <span
          class="track-md5-shield has-tip"
          role="img"
          aria-label="FLAC MD5 verified"
          title="The decoded FLAC audio matches the MD5 stored in the file."
        >
          <ShieldCheck size={16} aria-hidden="true" />
        </span>
      </Show>
      <Show when={quality()}>
        {(label) => (
          <Show
            when={props.file.badge}
            fallback={
              <StatusBadge tone="muted" title={"Declared audio format: " + label()}>
                {label()}
              </StatusBadge>
            }
          >
            {(badge) => <QualityBadge badge={badge()} />}
          </Show>
        )}
      </Show>
      <DetectionBadges file={props.file} />
    </div>
  );
}
