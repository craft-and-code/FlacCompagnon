import { Show, createMemo } from "solid-js";
import { missingChecks } from "../inspection/coverage";
import type { FileAnalysis } from "../types";

export function ChecksCell(props: { file: FileAnalysis }) {
  const checks = createMemo(() => missingChecks(props.file, (label) => label));
  return (
    <Show when={checks().length} fallback={<td class="c-muted">—</td>}>
      <td
        class="c-muted has-tip"
        title={checks()
          .map(({ label, detail }) => `${label}: ${detail}`)
          .join("\n")}
      >
        {checks()[0]?.label}
        <Show when={checks().length > 1}> +{checks().length - 1}</Show>
      </td>
    </Show>
  );
}
