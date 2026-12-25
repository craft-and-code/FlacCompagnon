import type { ParentProps } from "solid-js";
import "./TrackReportTable.css";

export function TrackReportTable(props: ParentProps<{ title: string }>) {
  return (
    <table class="track-report-table">
      <caption>{props.title}</caption>
      <tbody>{props.children}</tbody>
    </table>
  );
}
