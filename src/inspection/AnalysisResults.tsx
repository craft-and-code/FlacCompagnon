import { For, Show, createMemo, type JSX } from "solid-js";
import { ChevronRight, CircleCheck, TriangleAlert, CircleHelp } from "lucide-solid";
import { analysisWasRun } from "../format";
import type { TagSet } from "../types";
import { VerdictIcon } from "../components/VerdictCell";
import { VERDICT_LABELS, verdictOf } from "../verdict";
import { missingChecks, trackNotes, trackWarnings } from "./coverage";
import type { Track } from "./evidence";
import { SourceQuality } from "./SourceQuality";
import { useLanguage } from "./translation";
import "./AnalysisResults.css";

function measurement(value: unknown, unit = "", digits = 1) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) + unit : "—";
}

export function AnalysisMetrics(props: { track: Track; compact?: boolean }) {
  const t = useLanguage(),
    f = props.track;
  const checked = (name: string) => !f.error && analysisWasRun(f, name);
  const metrics = [
    [
      t("Source", "Source"),
      !checked("authenticity")
        ? "—"
        : f.detections?.summary === "Clean"
          ? t("No flags", "Sans alerte")
          : f.detections?.summary === "Flagged"
            ? t("Flagged", "À vérifier")
            : "—",
    ],
    [
      t("Effective depth", "Précision réelle"),
      measurement(checked("bit-depth") && f.real_bit_depth, " bits", 0),
    ],
    [
      t("Cutoff", "Coupure"),
      measurement(
        !checked("spectrum") || f.cutoff_hz == null ? null : f.cutoff_hz / 1000,
        " kHz",
        2,
      ),
    ],
    [t("Dynamics", "Dynamique"), measurement(checked("dynamics") && f.dr_db, " dB")],
    [t("Loudness", "Sonie"), measurement(checked("loudness") && f.integrated_lufs, " LUFS")],
    [
      t("True peak", "Crête vraie"),
      measurement(checked("clipping") && f.clipping?.true_peak_dbtp, " dBTP", 2),
    ],
    [
      t("Clip events", "Écrêtages"),
      measurement(checked("clipping") && f.clipping?.clip_events, "", 0),
    ],
  ];
  return (
    <dl class="inspect-metrics">
      <For each={props.compact ? metrics.slice(2, 6) : metrics}>
        {([name, value]) => (
          <div>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        )}
      </For>
    </dl>
  );
}

export function AnalysisResults(props: {
  track: Track;
  tags?: TagSet | null;
  children?: JSX.Element;
}) {
  const t = useLanguage();
  const checks = createMemo(() => (props.track.error ? [] : missingChecks(props.track, t)));
  return (
    <section class="inspect-results">
      <Verdict track={props.track} />
      <Show when={!props.track.error}>
        <SourceQuality track={props.track} tags={props.tags} />
      </Show>
      <AnalysisMetrics track={props.track} />
      <Show when={checks().length}>
        <section class="inspect-checks">
          <h4>{t("Checks without results", "Contrôles sans résultat")}</h4>
          <dl>
            <For each={checks()}>
              {(check) => (
                <div>
                  <dt>{check.label}</dt>
                  <dd>{check.detail}</dd>
                </div>
              )}
            </For>
          </dl>
        </section>
      </Show>
      <details class="inspect-report">
        <summary>
          <ChevronRight
            class="inspect-report-chevron"
            size={18}
            strokeWidth={1.6}
            aria-hidden="true"
          />
          {t("Full analysis results", "Résultats d’analyse complets")}
        </summary>
        {props.children}
      </details>
    </section>
  );
}

export function Verdict(props: { track: Track }) {
  const t = useLanguage(),
    f = props.track;
  const warnings = trackWarnings(f, t);
  const missing = missingChecks(f, t);
  const notes = trackNotes(f, t);
  const incomplete = f.error || f.detections?.summary !== "Clean" || missing.length > 0;
  const title = f.error
    ? t("Analysis failed", "Échec de l’analyse")
    : warnings.length
      ? t("Check this track", "Piste à vérifier")
      : incomplete
        ? t("Partial analysis", "Analyse partielle")
        : notes.length
          ? t("No alerts, with notes", "Aucune alerte, avec remarques")
          : t("No alerts detected", "Aucune alerte détectée");
  return (
    <div class="inspect-verdict" data-warning={warnings.length > 0} data-incomplete={!!incomplete}>
      {warnings.length ? (
        <TriangleAlert size={32} />
      ) : incomplete ? (
        <CircleHelp size={32} />
      ) : (
        <CircleCheck size={32} />
      )}
      <div>
        <h3
          title={
            !f.error && !warnings.length && incomplete
              ? t(
                  "Nothing suspicious was found, but some checks gave no result, so this is not a full all-clear.",
                  "Rien de suspect n’a été trouvé, mais certains contrôles n’ont pas donné de résultat : ce n’est donc pas un feu vert complet.",
                )
              : undefined
          }
        >
          {t("Analysis", "Analyse")} · {title}
          <span class={`verdict verdict-${verdictOf(f).level} inspect-verdict-level`}>
            <VerdictIcon level={verdictOf(f).level} />
            {VERDICT_LABELS[verdictOf(f).level]}
          </span>
        </h3>
        <p>
          {f.error ||
            warnings.join(" · ") ||
            (incomplete
              ? t("Some checks gave no result.", "Certains contrôles n’ont pas donné de résultat.")
              : notes.length
                ? t(
                    `Worth a look, but no sign of a fake or damaged file: ${notes.join(" · ")}.`,
                    `À regarder, mais rien n’indique un faux ou un fichier abîmé : ${notes.join(" · ")}.`,
                  )
                : t(
                    "No suspicious conversion or clipping reported.",
                    "Aucune conversion suspecte ni saturation signalée.",
                  ))}
        </p>
        <Show when={f.flac_md5?.state === "Match"}>
          <small>
            {t("FLAC checksum matched in the report.", "Signature FLAC conforme dans le rapport.")}
          </small>
        </Show>
      </div>
    </div>
  );
}
