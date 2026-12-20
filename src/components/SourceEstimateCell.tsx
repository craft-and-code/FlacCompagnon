import type { FileAnalysis } from "../types";
import { sourceEstimateView } from "../sourceEstimate";

/** "Est. source": the bitrate a file's bandwidth is typical of. */
export function SourceEstimateCell(props: { f: FileAnalysis }) {
  const view = () => sourceEstimateView(props.f);
  return (
    <td
      class="has-tip"
      classList={{ "c-warn": view().inflated, "c-muted": view().sortKbps == null }}
      title={view().tip}
    >
      {view().text}
    </td>
  );
}
