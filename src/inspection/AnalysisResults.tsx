import { createMemo, For, Show, type JSX } from "solid-js";
import { ChevronRight, CircleCheck, TriangleAlert, CircleHelp } from "lucide-solid";
import { analysisWasRun } from "../format";
import type { TagSet } from "../types";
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
  return (
    <section class="inspect-results">
      <AnalysisOverview track={props.track} />
      <Show when={!props.track.error}>
        <SourceQuality track={props.track} tags={props.tags} />
      </Show>
      <AnalysisMetrics track={props.track} />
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

export function AnalysisOverview(props: { track: Track; compact?: boolean }) {
  const t = useLanguage();
  const warnings = createMemo(() => trackWarnings(props.track, t));
  const missing = createMemo(() => missingChecks(props.track, t));
  const notes = createMemo(() => trackNotes(props.track, t));
  const empty = t("No findings to review.", "Aucun élément à examiner.");
  const visibleChecks = () => (props.track.error ? [] : missing());
  const compactSummary = () => {
    const checks = visibleChecks();
    const coverage = checks[0]
      ? checks[0].label + (checks.length > 1 ? ` +${checks.length - 1}` : "")
      : undefined;
    return [warnings()[0], coverage, notes()[0]].filter(Boolean).join(" · ") || empty;
  };
  const detail = () =>
    [...warnings(), ...visibleChecks().map((check) => check.detail), ...notes()].join("\n");
  return (
    <div
      class="inspect-analysis"
      data-warning={warnings().length > 0}
      data-incomplete={missing().length > 0}
    >
      {warnings().length ? (
        <TriangleAlert size={32} />
      ) : missing().length ? (
        <CircleHelp size={32} />
      ) : (
        <CircleCheck size={32} />
      )}
      <div>
        <h3>{t("Analysis", "Analyse")}</h3>
        <Show
          when={!props.compact}
          fallback={<p title={detail() || undefined}>{compactSummary()}</p>}
        >
          <Show when={warnings().length}>
            <p>{warnings().join(" · ")}</p>
          </Show>
          <Show when={visibleChecks().length}>
            <p>{t("Incomplete checks", "Contrôles incomplets")}</p>
            <ul class="inspect-analysis-missing">
              <For each={visibleChecks()}>{(check) => <li>{check.detail}</li>}</For>
            </ul>
          </Show>
          <Show when={notes().length}>
            <p>{notes().join(" · ")}</p>
          </Show>
          <Show when={!warnings().length && !missing().length && !notes().length}>
            <p>{empty}</p>
          </Show>
          <Show when={props.track.flac_md5?.state === "Match"}>
            <small>
              {t(
                "FLAC checksum matched in the report.",
                "Signature FLAC conforme dans le rapport.",
              )}
            </small>
          </Show>
        </Show>
      </div>
    </div>
  );
}
