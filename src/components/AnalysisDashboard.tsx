import { Button } from "@phemios/ui";
import { For, Show } from "solid-js";
import { fmtDurationLong, fmtSize } from "../format";
import type { AnalysisStatus } from "../types";
import { isProblem, VERDICT_LABELS } from "../verdict";
import { AnalysisActivity } from "./AnalysisActivity";
import { AnalysisLog } from "./AnalysisLog";
import {
  estimate,
  fmtElapsed,
  fmtFileRate,
  fmtFinishAt,
  fmtRate,
  fmtRemaining,
  type LogLine,
} from "./analysisStatusFormat";
import type { Problem } from "./useAnalysisMonitor";
import { VerdictIcon } from "./VerdictCell";
import { VerdictLegend, type VerdictCounts } from "./VerdictLegend";
import "./AnalysisDashboard.css";

export interface AnalysisDashboardProps {
  status: AnalysisStatus;
  counts: VerdictCounts;
  problems: readonly Problem[];
  audioSeconds: number;
  log: readonly LogLine[];
  cancelling: boolean;
  onCancel?: () => void;
  onCopied: () => void;
}

/// What fills the window while files are analyzed: where the batch stands,
/// how long is left, what each worker is doing and what has been found so far.
export function AnalysisDashboard(props: AnalysisDashboardProps) {
  const s = () => props.status;
  const est = () => estimate(s());
  const scanning = () => s().phase === "scanning";
  const problemCount = () =>
    [...props.counts].reduce((sum, [level, n]) => (isProblem(level) ? sum + n : sum), 0);
  return (
    <section class="analysis-dashboard" aria-live="polite" aria-busy="true">
      <div class="analysis-card analysis-headline">
        <div class="analysis-headline-row">
          <Show when={scanning()}>
            <span class="spinner" aria-hidden="true" />
          </Show>
          <div class="analysis-headline-what">
            <h2>
              {props.cancelling ? "Cancelling…" : scanning() ? "Scanning folders…" : "Analyzing"}
            </h2>
            <span class="analysis-muted analysis-path" title={s().root}>
              {s().root}
            </span>
          </div>
          <Show when={!scanning()}>
            <div class="analysis-headline-eta">
              <strong>{fmtRemaining(est().remainingMs)}</strong>
              <span class="analysis-muted">
                {fmtFinishAt(est().remainingMs)
                  ? `finishes around ${fmtFinishAt(est().remainingMs)} · from data read so far`
                  : "the estimate appears after about 10 s"}
              </span>
            </div>
          </Show>
          <Show when={props.onCancel}>
            <Button disabled={props.cancelling} onClick={() => props.onCancel?.()}>
              Cancel
            </Button>
          </Show>
        </div>
        <Show when={!scanning()}>
          <div class="analysis-bar-track">
            <div class="analysis-bar" style={{ width: `${est().percent}%` }} />
          </div>
          <div class="analysis-headline-foot analysis-muted">
            <span>
              {s().done} / {s().total} files · {fmtSize(s().done_bytes)} /{" "}
              {fmtSize(s().total_bytes)}
            </span>
            <span>{est().percent}%</span>
          </div>
        </Show>
      </div>

      <Show when={!scanning()}>
        <div class="analysis-tiles">
          <Tile label="Done" value={String(s().done)} sub={`of ${s().total} files`} />
          <Tile
            label="Speed"
            value={fmtRate(est().bytesPerSecond)}
            sub={`${fmtFileRate(est().filesPerSecond)} · ${s().threads} threads`}
          />
          <Tile
            label="Elapsed"
            value={fmtElapsed(s().elapsed_ms)}
            sub={`scan took ${(s().scan_ms / 1000).toFixed(1)} s`}
          />
          <Tile
            label="Audio checked"
            value={fmtDurationLong(props.audioSeconds)}
            sub="total playing time"
          />
          <Tile
            label="Need a look"
            value={String(problemCount())}
            sub="files not OK so far"
            tone={problemCount() ? "bad" : undefined}
          />
        </div>
      </Show>

      <div class="analysis-columns">
        <AnalysisActivity status={s()} />
        <section class="analysis-card">
          <h3 class="analysis-card-title">Verdicts so far</h3>
          <VerdictLegend counts={props.counts} />
          <h3 class="analysis-card-title">Latest files that need a look</h3>
          <ul class="analysis-problems">
            <For each={props.problems} fallback={<li class="analysis-muted">Nothing so far.</li>}>
              {(problem) => (
                <li title={problem.reason}>
                  <span class="analysis-problem-file">{problem.file}</span>
                  <span class={`verdict verdict-${problem.level}`}>
                    <VerdictIcon level={problem.level} size={13} />
                    {VERDICT_LABELS[problem.level]}
                  </span>
                  <span class="analysis-muted analysis-problem-reason">{problem.reason}</span>
                </li>
              )}
            </For>
          </ul>
        </section>
      </div>

      <AnalysisLog lines={props.log} onCopied={props.onCopied} />
    </section>
  );
}

function Tile(props: { label: string; value: string; sub: string; tone?: "bad" }) {
  return (
    <div class="analysis-card analysis-tile">
      <span class="analysis-card-title">{props.label}</span>
      <strong data-tone={props.tone}>{props.value}</strong>
      <span class="analysis-muted">{props.sub}</span>
    </div>
  );
}
