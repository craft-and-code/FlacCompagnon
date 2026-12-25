import { StatusBadge } from "@phemios/ui";
import ShieldCheck from "lucide-solid/icons/shield-check";
import ShieldX from "lucide-solid/icons/shield-x";
import { children, Show, type ParentProps } from "solid-js";
import { DetectionBadges, QualityBadge } from "../components/DetectionCells";
import { analysisWasRun } from "../format";
import { reportedFlacMd5, type Track } from "./evidence";
import { reportedQualityBadge, sourceQuality } from "./qualityEvidence";
import { useLanguage } from "./translation";
import "./TrackBadges.css";

export function BadgedTrackTitle(props: ParentProps<{ file: Track }>) {
  const title = children(() => props.children);
  return (
    <div class="track-title">
      {title() ?? <h2 title={props.file.file_name}>{props.file.file_name}</h2>}
      <TrackBadges file={props.file} />
    </div>
  );
}

function Md5Shield(props: { file: Track }) {
  const t = useLanguage();
  const shield = () => {
    const status = reportedFlacMd5(props.file);
    switch (status?.state) {
      case "Match":
        if (props.file.error) return;
        return {
          failed: false,
          label: t("FLAC MD5 verified", "MD5 FLAC vérifié"),
          detail: t(
            "The decoded FLAC audio matches the MD5 stored in the file.",
            "L’audio FLAC décodé concorde avec le MD5 stocké dans le fichier.",
          ),
        };
      case "Mismatch":
        return {
          failed: true,
          label: t("FLAC MD5 mismatch", "MD5 FLAC différent"),
          detail: t(
            "The MD5 of the decoded FLAC audio differs from the MD5 stored in the file.",
            "Le MD5 de l’audio FLAC décodé diffère du MD5 stocké dans le fichier.",
          ),
        };
      case "Error":
        return {
          failed: true,
          label: t("FLAC MD5 check failed", "Vérification du MD5 FLAC impossible"),
          detail: t("FLAC MD5 check failed.", "La vérification du MD5 FLAC a échoué.") +
            (status.detail ? ` ${status.detail}` : ""),
        };
    }
  };
  return (
    <Show when={shield()}>
      {(status) => (
        <span
          class="track-md5-shield has-tip"
          classList={{ "track-md5-shield-error": status().failed }}
          role="img"
          aria-label={status().label}
          title={status().detail}
        >
          <Show when={status().failed} fallback={<ShieldCheck size={16} aria-hidden="true" />}>
            <ShieldX size={16} aria-hidden="true" />
          </Show>
        </span>
      )}
    </Show>
  );
}

/** Container quality and analysis findings describe different properties. */
function TrackBadges(props: { file: Track }) {
  const checksRan = () => analysisWasRun(props.file, "authenticity");
  const quality = () => {
    const { quality } = sourceQuality(props.file);
    if (quality === "cd") return "CD";
    if (quality === "hires") return "Hi-Res";
    if (quality === "dsd") return props.file.format;
  };
  return (
    <div class="track-badges" role="group" aria-label="Track integrity, quality and detections">
      <Md5Shield file={props.file} />
      <Show when={quality()}>
        {(label) => (
          <Show
            when={checksRan() && reportedQualityBadge(props.file)}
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
      <Show when={props.file.error || (checksRan() && (props.file.detections || props.file.lossy_bandwidth_hint))}>
        <DetectionBadges file={props.file} />
      </Show>
    </div>
  );
}
