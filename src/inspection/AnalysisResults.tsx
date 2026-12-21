import { createMemo, For, Show, type JSX } from "solid-js";
import { ChevronRight, CircleCheck, TriangleAlert, CircleHelp } from "lucide-solid";
import { analysisWasRun } from "../format";
import type { TagSet } from "../types";
import { fileWarnings, missingChecks, signalFindings, signalLabel, trackNotes, trackWarnings } from "./coverage";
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
  const warnings = createMemo(() => fileWarnings(props.track, t));
  const notes = createMemo(() => [...warnings(), ...trackNotes(props.track, t)]);
  const signals = createMemo(() => signalFindings(props.track, t));
  const checks = createMemo(() => (props.track.error ? [] : missingChecks(props.track, t)));
  const rateCheck = createMemo(() => checks().find((check) => check.kind === "unsupported-rate"));
  const otherChecks = createMemo(() => checks().filter((check) => check.kind !== "unsupported-rate"));
  const reportFindings = () => [
    ...signals().map(signalLabel),
    ...notes(),
  ];
  return (
    <section class="inspect-results">
      <Show when={!props.track.error} fallback={
        <div class="inspect-analysis" data-error="true" role="alert">
          <TriangleAlert size={32} aria-hidden="true" />
          <div>
            <h3>{t("Analysis failed", "Échec de l’analyse")}</h3>
            <p>{props.track.error}</p>
          </div>
        </div>
      }>
        <Show when={signals().length || notes().length || checks().length}>
          <div class="inspect-analysis-line">
            <For each={signals()}>
              {(finding) => <AnalysisStatus label={signalLabel(finding)} kind="warning" />}
            </For>
            <Show when={notes()[0]}>
              {(first) => (
                <AnalysisStatus
                  label={withExtraCount(first(), notes().length)}
                  kind={warnings().length ? "warning" : "note"}
                  detail={notes().join("\n")}
                />
              )}
            </Show>
            <Show when={rateCheck()}>
              {(check) => <AnalysisStatus label={check().label} kind="check" detail={check().detail} />}
            </Show>
            <Show when={otherChecks()[0]}>
              {(first) => (
                <AnalysisStatus
                  label={withExtraCount(first().label, otherChecks().length)}
                  kind="check"
                  detail={otherChecks().map(({ label, detail }) => `${label}: ${detail}`).join("\n")}
                />
              )}
            </Show>
          </div>
        </Show>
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
        <Show when={reportFindings().length}>
          <h3 class="inspect-report-heading">
            {t("Findings", "Observations")}
          </h3>
          <ul class="inspect-report-list">
            <For each={reportFindings()}>{(finding) => <li>{finding}</li>}</For>
          </ul>
        </Show>
        <Show when={checks().length}>
          <h3 class="inspect-report-heading">
            {t("Checks without results", "Contrôles sans résultat")}
          </h3>
          <ul class="inspect-report-list">
            <For each={checks()}>
              {({ label, detail }) => (
                <li><strong>{label}</strong> · {detail}</li>
              )}
            </For>
          </ul>
        </Show>
        {props.children}
      </details>
    </section>
  );
}

function AnalysisStatus(props: {
  label: string;
  kind: "warning" | "note" | "check";
  detail?: string;
}) {
  return (
    <span class="inspect-analysis-status" data-warning={props.kind === "warning"} title={props.detail}>
      {props.kind === "check" ? <CircleHelp aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
      <span>{props.label}</span>
    </span>
  );
}

function withExtraCount(label: string, count: number) {
  return count > 1 ? `${label} +${count - 1}` : label;
}

export function AnalysisOverview(props: { track: Track }) {
  const t = useLanguage();
  const warnings = createMemo(() => trackWarnings(props.track, t));
  const missing = createMemo(() => missingChecks(props.track, t));
  const notes = createMemo(() => trackNotes(props.track, t));
  const empty = t("No findings to review.", "Aucun élément à examiner.");
  const visibleChecks = () => (props.track.error ? [] : missing());
  const compactSummary = () => {
    const checks = visibleChecks();
    const coverage = checks[0] ? withExtraCount(checks[0].label, checks.length) : undefined;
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
        <p title={detail() || undefined}>{compactSummary()}</p>
      </div>
    </div>
  );
}
