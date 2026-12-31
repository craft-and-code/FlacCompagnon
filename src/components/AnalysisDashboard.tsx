import { Button } from "@phemios/ui";
import { For, Show } from "solid-js";
import { fmtDurationLong, fmtFileCount, fmtSize } from "../format";
import type { AnalysisStatus } from "../types";
import { AnalysisActivity } from "./AnalysisActivity";
import { AnalysisLog } from "./AnalysisLog";
import {
  fmtElapsed,
  fmtFileRate,
  fmtFinishAt,
  fmtRate,
  fmtRemaining,
  fmtThreadLimit,
  type Estimate,
  type LogLine,
} from "./analysisStatusFormat";
import type { Problem } from "./useAnalysisMonitor";
import "./AnalysisDashboard.css";

export interface AnalysisDashboardProps {
  status: AnalysisStatus;
  estimate: Estimate;
  reviewCount: number;
  checks: ReadonlyMap<string, number>;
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
  const est = () => props.estimate;
  const scanning = () => s().phase === "scanning";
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
              {s().done} / {fmtFileCount(s().total)} · {fmtSize(s().done_bytes)} /{" "}
              {fmtSize(s().total_bytes)}
            </span>
            <span>{est().percent}%</span>
          </div>
        </Show>
      </div>

      <Show when={!scanning()}>
        <div class="analysis-tiles">
          <Tile label="Done" value={String(s().done)} sub={`of ${fmtFileCount(s().total)}`} />
          <Tile
            label="Speed"
            value={fmtRate(est().bytesPerSecond)}
            sub={`${fmtFileRate(est().filesPerSecond)} · ${fmtThreadLimit(s().threads)}`}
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
            label="To review"
            value={String(props.reviewCount)}
            sub={props.reviewCount === 1 ? "file with findings" : "files with findings"}
            tone={props.reviewCount ? "bad" : undefined}
          />
        </div>
      </Show>

      <div class="analysis-columns">
        <AnalysisActivity status={s()} />
        <section class="analysis-card">
          <h3 class="analysis-card-title">To review</h3>
          <ul class="analysis-problems">
            <For each={props.problems} fallback={<li class="analysis-muted">Nothing so far.</li>}>
              {(problem) => (
                <li>
                  <span class="analysis-problem-file" title={problem.file}>{problem.file}</span>
                  <span class="analysis-muted analysis-problem-reason">{problem.reasons.join(" · ")}</span>
                </li>
              )}
            </For>
          </ul>
          <Show when={props.checks.size}>
            <h3 class="analysis-card-title">Incomplete checks</h3>
            <dl class="analysis-incomplete">
              <For each={[...props.checks]}>
                {([check, count]) => (
                  <div>
                    <dt>{check}</dt>
                    <dd>{fmtFileCount(count)}</dd>
                  </div>
                )}
              </For>
            </dl>
          </Show>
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
