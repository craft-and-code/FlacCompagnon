import { Show, createMemo } from "solid-js";
import type { TagSet } from "../types";
import type { Track } from "./evidence";
import { compareQualityTags, sourceQuality } from "./qualityEvidence";
import { SummaryCard, type SummaryTone } from "./SummaryCard";
import { useLanguage } from "./translation";
import "./SourceQuality.css";

export function SourceQuality(props: { track: Track; tags?: TagSet | null }) {
  const t = useLanguage();
  const source = createMemo(() => sourceQuality(props.track));
  const tag = createMemo(() => compareQualityTags(props.track, props.tags));
  const labels = {
    cd: t("CD quality", "Qualité CD"),
    hires: "Hi-Res",
    get dsd() { return props.track.format; },
    lossy: t("Lossy audio", "Audio avec perte"),
    get other() { return props.track.format; },
    unknown: t("Unknown quality", "Qualité inconnue"),
  };
  const assessment = {
    consistent: t(
      "Consistent with the file specs",
      "Cohérent avec les caractéristiques du fichier",
    ),
    transcode: t("Suspected lossy source", "Source avec perte suspectée"),
    resolution: t(
      "Declared resolution may be inflated",
      "Résolution annoncée possiblement gonflée",
    ),
    unchecked: t("Source quality unverified", "Qualité de la source non vérifiée"),
  };
  const comparisons = {
    matches: t("Consistent with the analysis", "Cohérent avec l’analyse"),
    differs: t("Does not match", "Écart détecté"),
    unverified: t("Not confirmed", "Non confirmé"),
  };
  const evidenceTones: Record<keyof typeof assessment, SummaryTone> = {
    consistent: "positive",
    transcode: "notice",
    resolution: "notice",
    unchecked: "neutral",
  };
  const specs = () => {
    const { declared_bits: bits, sample_rate: rate } = props.track;
    const khz =
      rate && rate > 0 ? new Intl.NumberFormat(t("en", "fr")).format(rate / 1000) + " kHz" : "";
    return [bits && bits > 0 ? t(`${bits}-bit`, `${bits} bits`) : "", khz]
      .filter(Boolean)
      .join(" / ");
  };
  return (
    <SummaryCard
      label={t("File quality", "Qualité du fichier")}
      tone={source().quality === "lossy" ? "neutral" : evidenceTones[source().evidence]}
    >
      <p>
        {labels[source().quality]}
        <Show when={specs()}>{(value) => <> · {value()}</>}</Show>
      </p>
      <Show when={source().quality !== "lossy"}>
        <p>{assessment[source().evidence]}</p>
      </Show>
      <Show when={tag()} keyed>
        {(claim) => (
          <p>
            {t("Quality tag", "Qualité dans les tags")} · {claim.label} ·{" "}
            <span class="source-quality-tag" data-evidence={claim.match}>{comparisons[claim.match]}</span>
          </p>
        )}
      </Show>
    </SummaryCard>
  );
}
