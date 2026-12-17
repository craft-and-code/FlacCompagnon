import { For, Show } from "solid-js";
import { fmtSize } from "../format";
import type { AnalysisStatus } from "../types";
import { fmtElapsed, STAGE_LABELS } from "./analysisStatusFormat";
import "./AnalysisActivity.css";

/// The stages of the batch, then each file a worker is on and its step.
export function AnalysisActivity(props: { status: AnalysisStatus }) {
  const s = () => props.status;
  const scanning = () => s().phase === "scanning";
  return (
    <section class="analysis-card analysis-activity">
      <h3 class="analysis-card-title">Stages</h3>
      <ol class="analysis-stages">
        <li data-state={scanning() ? "active" : "done"}>
          <span>Scanning folders</span>
          <span class="analysis-muted">
            {scanning()
              ? "looking for audio files…"
              : `${s().found} ${s().found === 1 ? "file" : "files"} · ${(s().scan_ms / 1000).toFixed(1)} s`}
          </span>
        </li>
        <Show when={!scanning() && s().skipped > 0}>
          <li data-state="done">
            <span>Reusing earlier results</span>
            <span class="analysis-muted">{s().skipped} unchanged, not analyzed again</span>
          </li>
        </Show>
        <li data-state={scanning() ? "waiting" : "active"}>
          <span>Analyzing</span>
          <span class="analysis-muted">{scanning() ? "next" : `${s().done} / ${s().total}`}</span>
        </li>
      </ol>
      <Show when={!scanning()}>
        <h3 class="analysis-card-title">Now processing</h3>
        <table class="analysis-active">
          <colgroup>
            <col class="analysis-active-file" />
            <col />
            <col class="analysis-active-time" />
          </colgroup>
          <tbody>
            <For
              each={s().active}
              fallback={
                <tr>
                  <td colSpan={3} class="analysis-muted">
                    Starting workers…
                  </td>
                </tr>
              }
            >
              {(file) => (
                <tr>
                  <td title={file.file}>{file.file}</td>
                  <td class="analysis-muted" title={STAGE_LABELS[file.stage]}>
                    {STAGE_LABELS[file.stage]} · {fmtSize(file.size_bytes)}
                  </td>
                  <td class="analysis-num">{fmtElapsed(file.elapsed_ms)}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </section>
  );
}
