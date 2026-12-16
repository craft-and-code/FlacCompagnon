import { Show } from "solid-js";
import type { TagSet } from "../types";
import type { Track } from "./evidence";
import { compareQualityTags, sourceQuality } from "./qualityEvidence";
import { useLanguage } from "./translation";
import "./SourceQuality.css";

export function SourceQuality(props: { track: Track; tags?: TagSet | null }) {
  const t = useLanguage();
  const source = () => sourceQuality(props.track);
  const tag = () => compareQualityTags(props.track, props.tags);
  const labels = {
    cd: t("CD quality", "Qualité CD"),
    hires: "Hi-Res",
    dsd: props.track.format,
    lossy: t("Lossy audio", "Audio avec perte"),
    other: props.track.format,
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
  const specs = () => {
    const { declared_bits: bits, sample_rate: rate } = props.track;
    const khz =
      rate && rate > 0 ? new Intl.NumberFormat(t("en", "fr")).format(rate / 1000) + " kHz" : "";
    return [bits && bits > 0 ? t(`${bits}-bit`, `${bits} bits`) : "", khz]
      .filter(Boolean)
      .join(" / ");
  };
  return (
    <dl class="inspect-source-quality">
      <div>
        <dt>{t("File quality", "Qualité du fichier")}</dt>
        <dd>
          <strong>{labels[source().quality]}</strong>
          <Show when={specs()}>{(value) => <span> · {value()}</span>}</Show>
          <Show when={source().quality !== "lossy"}>
            <span data-evidence={source().evidence}> · {assessment[source().evidence]}</span>
          </Show>
        </dd>
      </div>
      <Show when={tag()} keyed>
        {(claim) => (
          <div>
            <dt>{t("Quality tag", "Qualité dans les tags")}</dt>
            <dd>
              <strong>{claim.label}</strong>
              <span data-evidence={claim.match}> · {comparisons[claim.match]}</span>
            </dd>
          </div>
        )}
      </Show>
    </dl>
  );
}
