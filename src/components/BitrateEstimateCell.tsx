import type { FileAnalysis } from "../types";
import { bitrateEstimateView } from "../bitrateEstimate";

/** "Est. bitrate": what the audio is worth, to compare with "Bitrate". */
export function BitrateEstimateCell(props: { f: FileAnalysis }) {
  const view = () => bitrateEstimateView(props.f);
  return (
    <td
      class="has-tip"
      classList={{ "c-warn": view().tone === "warn", "c-muted": view().tone === "muted" }}
      title={view().tip}
    >
      {view().text}
    </td>
  );
}
