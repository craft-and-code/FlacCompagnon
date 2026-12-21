import { createMemo, For, Show } from "solid-js";
import { english, missingChecks, signalFindings, signalLabel } from "../inspection/coverage";
import type { Finding } from "../inspection/evidence";
import type { FileAnalysis } from "../types";
import "./AnalysisCells.css";

export function ChecksCell(props: { file: FileAnalysis }) {
  const checks = createMemo(() => missingChecks(props.file, english));
  return (
    <Show when={checks().length} fallback={<td class="c-muted">—</td>}>
      <td
        class="c-muted has-tip"
        title={checks()
          .map(({ label, detail, kind }) => (kind === "skipped" ? `${label}: ${detail}` : detail))
          .join("\n")}
      >
        {checks()[0]?.label}
        <Show when={checks().length > 1}> +{checks().length - 1}</Show>
      </td>
    </Show>
  );
}

export function SignalCell(props: { file: FileAnalysis; inspect?: (finding: Finding) => void }) {
  const items = createMemo(() => signalFindings(props.file, english));
  return (
    <Show when={items().length} fallback={<td class="c-muted">—</td>}>
      <td>
        <div class="result-signal-items">
          <For each={items()}>
            {(item) => (
              <Show when={props.inspect} fallback={<span>{signalLabel(item)}</span>}>
                {(inspect) => (
                  <button
                    type="button"
                    class="link-btn"
                    onClick={(event) => {
                      event.stopPropagation();
                      inspect()(item);
                    }}
                  >
                    {signalLabel(item)}
                  </button>
                )}
              </Show>
            )}
          </For>
        </div>
      </td>
    </Show>
  );
}
