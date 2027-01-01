import { Button } from "@phemios/ui";
import { Show } from "solid-js";
import { useLanguage } from "../../src/inspection/translation";
import type { useBatch } from "./useBatch";
import "./AnalysisProgress.css";

export function AnalysisProgress(props: { job: ReturnType<typeof useBatch> }) {
  const t = useLanguage();
  const stages = {
    probing: t("Reading metadata", "Lecture des métadonnées"),
    decoding: t("Decoding and measuring", "Décodage et mesures"),
    transcoding_search: t("Checking AAC and MP3", "Vérification AAC et MP3"),
  };
  const message = () => {
    const state = props.job.progress();
    if (!state?.total) return t("Reading selection…", "Lecture de la sélection…");
    const stage = state.stage ? stages[state.stage] : t("Loading", "Chargement");
    return props.job.isBatch()
      ? [String(state.index + 1) + " / " + state.total, stage, state.path].join(" · ")
      : stage;
  };
  return (
    <Show when={props.job.progress()}>
      {(state) => (
        <div class="batch-progress">
          <p role="status" title={message()}>
            {message()}
          </p>
          <Show
            when={state().total > 1}
            fallback={<progress aria-label={t("Analysis", "Analyse")} />}
          >
            <progress
              aria-label={t("Analysis", "Analyse")}
              max={state().total}
              value={state().index}
            />
          </Show>
          <Button onClick={props.job.stop}>{t("Cancel", "Annuler")}</Button>
        </div>
      )}
    </Show>
  );
}
