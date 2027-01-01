import { For, type JSX } from "solid-js";
import { AnalysisMetrics } from "../../src/inspection/AnalysisMetrics";
import type { Track } from "../../src/inspection/evidence";
import { SummaryCard } from "../../src/inspection/SummaryCard";
import { useLanguage } from "../../src/inspection/translation";
import "./PendingResults.css";

export function PendingResults(props: { metadata: Track; progress: JSX.Element }) {
  const t = useLanguage();
  const labels = [
    t("File quality", "Qualité du fichier"),
    t("Clipping", "Écrêtage"),
    t("Dynamics", "Dynamique"),
  ];
  return (
    <section class="inspect-results">
      {props.progress}
      <ul class="track-summary" role="list" aria-busy="true">
        <For each={labels}>
          {(label) => (
            <SummaryCard tone="neutral" label={label}>
              <span class="inspect-placeholder" aria-hidden="true" />
              <span class="inspect-placeholder" aria-hidden="true" />
            </SummaryCard>
          )}
        </For>
      </ul>
      <AnalysisMetrics track={props.metadata} pending />
      <div class="inspect-report batch-waiting" aria-disabled="true">
        {t("Full analysis results", "Résultats d’analyse complets")}
      </div>
    </section>
  );
}
